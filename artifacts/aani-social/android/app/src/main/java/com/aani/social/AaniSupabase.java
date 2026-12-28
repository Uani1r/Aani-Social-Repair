package com.aani.social;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.List;

/**
 * نداءات Supabase من الكود الأصلي (بلا React): تأكيد تسليم الرسالة من رمز
 * الإشعار، ورفض/إنهاء المكالمة من إجراء واجهة النظام. المفتاح المستخدم هو
 * المفتاح العام (publishable) نفسه الموجود في supabase.ts، والرمز الخام لا
 * يُرسل أبداً: يُرسل SHA-256 hex فقط. جلسة المستخدم تُمرَّر من الصفحة عند
 * تسجيل الدخول وتُحفظ محلياً لنداءات authenticated.
 */
final class AaniSupabase {
    private static final String PREFS = "aani_native_call";
    private static final String KEY_TOKEN = "access_token";
    private static final String KEY_URL = "supabase_url";
    private static final String KEY_PUBLIC = "supabase_key";
    private static final String KEY_QUEUE = "delivery_queue";
    private static final String DEFAULT_URL = "https://auqqqwfjxrxizlmeweka.supabase.co";
    private static final String DEFAULT_PUBLIC_KEY = "sb_publishable_RD_YttgesZJraGb7dvuArQ_ggxUCfmt";

    private AaniSupabase() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void setAuthSession(Context context, String accessToken, String supabaseUrl, String supabaseKey) {
        SharedPreferences.Editor editor = prefs(context).edit();
        if (accessToken == null || accessToken.trim().isEmpty()) editor.remove(KEY_TOKEN);
        else editor.putString(KEY_TOKEN, accessToken.trim());
        if (supabaseUrl != null && supabaseUrl.startsWith("https://")) editor.putString(KEY_URL, supabaseUrl.trim());
        if (supabaseKey != null && !supabaseKey.trim().isEmpty()) editor.putString(KEY_PUBLIC, supabaseKey.trim());
        editor.apply();
    }

    private static String baseUrl(Context context) {
        return prefs(context).getString(KEY_URL, DEFAULT_URL);
    }

    private static String publicKey(Context context) {
        return prefs(context).getString(KEY_PUBLIC, DEFAULT_PUBLIC_KEY);
    }

    private static String accessToken(Context context) {
        String token = prefs(context).getString(KEY_TOKEN, "");
        return token == null ? "" : token;
    }

    private static boolean postRpc(Context context, String path, JSONObject body, String bearer) {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(baseUrl(context) + "/rest/v1/rpc/" + path);
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("POST");
            connection.setConnectTimeout(10_000);
            connection.setReadTimeout(10_000);
            connection.setDoOutput(true);
            String key = publicKey(context);
            connection.setRequestProperty("apikey", key);
            connection.setRequestProperty("authorization", "Bearer " + (bearer == null || bearer.isEmpty() ? key : bearer));
            connection.setRequestProperty("content-type", "application/json");
            connection.setRequestProperty("accept", "application/json");
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream output = connection.getOutputStream()) {
                output.write(bytes);
            }
            int code = connection.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Exception error) {
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    static String sha256Hex(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(bytes.length * 2);
            for (byte item : bytes) hex.append(String.format("%02x", item));
            return hex.toString();
        } catch (Exception error) {
            return "";
        }
    }

    private static List<String> readQueue(Context context) {
        List<String> result = new ArrayList<>();
        try {
            String raw = prefs(context).getString(KEY_QUEUE, "[]");
            JSONArray array = new JSONArray(raw == null ? "[]" : raw);
            for (int index = 0; index < array.length(); index++) {
                String hash = array.optString(index, "");
                if (hash.matches("^[0-9a-f]{64}$")) result.add(hash);
            }
        } catch (Exception ignored) {
            // طابور تالف = لا شيء معلّق.
        }
        return result;
    }

    private static void writeQueue(Context context, List<String> hashes) {
        JSONArray array = new JSONArray();
        for (String hash : hashes) array.put(hash);
        prefs(context).edit().putString(KEY_QUEUE, array.toString()).apply();
    }

    private static boolean postDeliveryHash(Context context, String hash) {
        try {
            JSONObject body = new JSONObject();
            body.put("p_token_hash", hash);
            return postRpc(context, "aani_confirm_message_delivery", body, null);
        } catch (Exception error) {
            return false;
        }
    }

    /** تأكيد تسليم رسالة بعد عرض إشعارها فعلاً؛ الفشل يبقى في الطابور لإعادة المحاولة. */
    static void confirmDelivery(Context context, String token, String messageId) {
        if (token == null || token.trim().isEmpty()) return;
        final String hash = sha256Hex(token.trim());
        if (hash.length() != 64) return;
        final Context app = context.getApplicationContext();
        AaniCallState.runBackground(() -> {
            synchronized (AaniSupabase.class) {
                List<String> queue = readQueue(app);
                if (!queue.contains(hash)) queue.add(hash);
                writeQueue(app, queue);
            }
            flushPendingDeliveries(app);
        });
    }

    /** إرسال كل تأكيدات التسليم المعلّقة؛ يُستدعى عند الاستيقاظ أو وصول إشعار جديد. */
    static void flushPendingDeliveries(Context context) {
        final Context app = context.getApplicationContext();
        AaniCallState.runBackground(() -> {
            synchronized (AaniSupabase.class) {
                List<String> queue = readQueue(app);
                if (queue.isEmpty()) return;
                List<String> remaining = new ArrayList<>();
                for (String hash : queue) {
                    if (!postDeliveryHash(app, hash)) remaining.add(hash);
                }
                writeQueue(app, remaining);
            }
        });
    }

    static void declineCall(Context context, String callId) {
        if (callId == null || callId.isEmpty()) return;
        final Context app = context.getApplicationContext();
        AaniCallState.runBackground(() -> {
            String bearer = accessToken(app);
            if (bearer.isEmpty()) return;
            try {
                JSONObject body = new JSONObject();
                body.put("p_call_id", callId);
                postRpc(app, "aani_decline_call_session", body, bearer);
            } catch (Exception ignored) {
                // أفضل جهد: الجلسة تنتهي أيضاً بانتهاء صلاحية الرنين.
            }
        });
    }

    static void endCall(Context context, String callId, String reason) {
        if (callId == null || callId.isEmpty()) return;
        final Context app = context.getApplicationContext();
        AaniCallState.runBackground(() -> {
            String bearer = accessToken(app);
            if (bearer.isEmpty()) return;
            try {
                JSONObject body = new JSONObject();
                body.put("p_call_id", callId);
                body.put("p_reason", reason == null || reason.isEmpty() ? "ended" : reason);
                postRpc(app, "aani_end_call_session", body, bearer);
            } catch (Exception ignored) {
                // أفضل جهد.
            }
        });
    }
}
