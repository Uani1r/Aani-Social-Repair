package com.aani.social;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * نداءات Supabase من الكود الأصلي (بلا React): تأكيد تسليم الرسالة من رمز
 * الإشعار، ورفض/إنهاء المكالمة من إجراء واجهة النظام. المفتاح المستخدم هو
 * المفتاح العام (publishable) نفسه الموجود في supabase.ts، والرمز الخام لا
 * يُرسل أبداً: يُرسل SHA-256 hex فقط.
 *
 * جلسة المستخدم: Access Token يُخزَّن مشفراً بمفتاح AES/GCM في Android Keystore
 * (لا نص عادي في SharedPreferences). لا يُخزَّن Service Role Key ولا أي سر خادم.
 * إذا انتهت صلاحية الرمز (401) أو لم يوجد رمز، يُحفظ إجراء القبول/الرفض/الإنهاء
 * مع call_id ليتمّه React بعد استعادة جلسة المستخدم بدل ادعاء نجاح وهمي.
 */
final class AaniSupabase {
    private static final String PREFS = "aani_native_call";
    private static final String KEY_TOKEN_CIPHER = "access_token_cipher";
    private static final String KEY_TOKEN_LEGACY = "access_token";
    private static final String KEY_TOKEN_SUB = "access_token_sub";
    private static final String KEY_URL = "supabase_url";
    private static final String KEY_PUBLIC = "supabase_key";
    private static final String KEY_QUEUE = "delivery_queue";
    private static final String KEY_PENDING_ACTION = "pending_call_action";
    private static final String KEYSTORE = "AndroidKeyStore";
    private static final String KEY_ALIAS = "aani_native_call_token_key";
    private static final String DEFAULT_URL = "https://auqqqwfjxrxizlmeweka.supabase.co";
    private static final String DEFAULT_PUBLIC_KEY = "sb_publishable_RD_YttgesZJraGb7dvuArQ_ggxUCfmt";

    private AaniSupabase() {}

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static SecretKey tokenKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance(KEYSTORE);
        keyStore.load(null);
        if (keyStore.containsAlias(KEY_ALIAS)) {
            return (SecretKey) keyStore.getKey(KEY_ALIAS, null);
        }
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE);
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build();
        generator.init(spec);
        return generator.generateKey();
    }

    private static String encryptToken(String token) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, tokenKey());
            byte[] ciphertext = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP)
                + ":" + Base64.encodeToString(ciphertext, Base64.NO_WRAP);
        } catch (Exception error) {
            return "";
        }
    }

    private static String decryptToken(String stored) {
        if (stored == null || stored.isEmpty()) return "";
        try {
            String[] parts = stored.split(":", 2);
            if (parts.length != 2) return "";
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(
                Cipher.DECRYPT_MODE,
                tokenKey(),
                new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP))
            );
            byte[] plain = cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP));
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Exception error) {
            return "";
        }
    }

    /** فك Base64URL صارم (بلا حشو وبأبجدية Base64URL وحدها) إلى بايتات. */
    private static byte[] decodeBase64Url(String segment) {
        if (segment == null || segment.isEmpty()) return null;
        if ((segment.length() & 3) == 1) return null;
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        int buffer = 0;
        int bits = 0;
        for (int index = 0; index < segment.length(); index++) {
            char value = segment.charAt(index);
            int code;
            if (value >= 'A' && value <= 'Z') code = value - 'A';
            else if (value >= 'a' && value <= 'z') code = value - 'a' + 26;
            else if (value >= '0' && value <= '9') code = value - '0' + 52;
            else if (value == '-') code = 62;
            else if (value == '_') code = 63;
            else return null;
            buffer = (buffer << 6) | code;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out.write((buffer >> bits) & 0xFF);
            }
        }
        return out.toByteArray();
    }

    /** فك جزء JWT والتحقق من أنه كائن JSON صالح (Header وPayload). */
    private static JSONObject decodeJwtSegment(String segment) {
        if (segment == null || segment.isEmpty()) return null;
        byte[] decoded = decodeBase64Url(segment);
        if (decoded == null || decoded.length == 0) return null;
        try {
            String text = new String(decoded, StandardCharsets.UTF_8).trim();
            if (!text.startsWith("{")) return null;
            return new JSONObject(text);
        } catch (Exception error) {
            return null;
        }
    }

    /**
     * subject (sub) من JWT لربط الإجراءات المعلقة بالمستخدم الحالي.
     * يُقبل فقط JWT بثلاثة أجزاء بالضبط (Header.Payload.Signature) وبلا جزء
     * فارغ، مع Header وPayload صالحين Base64URL/JSON، وsub نصي غير فارغ.
     */
    static String tokenSubject(String token) {
        if (token == null) return "";
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3) return "";
        if (parts[0].isEmpty() || parts[1].isEmpty() || parts[2].isEmpty()) return "";
        if (decodeJwtSegment(parts[0]) == null) return "";
        JSONObject payload = decodeJwtSegment(parts[1]);
        if (payload == null) return "";
        Object sub = payload.opt("sub");
        if (!(sub instanceof String)) return "";
        return ((String) sub).trim();
    }

    /** يعيد الرمز فقط إذا كان JWT صالحاً وsubject المطابق مخزوناً وغير فارغ. */
    static String tokenForSubject(String token, String expectedSubject) {
        if (token == null) return "";
        String trimmed = token.trim();
        if (trimmed.isEmpty()) return "";
        String subject = tokenSubject(trimmed);
        String expected = expectedSubject == null ? "" : expectedSubject.trim();
        if (subject.isEmpty() || expected.isEmpty() || !subject.equals(expected)) return "";
        return trimmed;
    }

    static void setAuthSession(Context context, String accessToken, String supabaseUrl, String supabaseKey) {
        SharedPreferences.Editor editor = prefs(context).edit();
        String trimmed = accessToken == null ? "" : accessToken.trim();
        if (trimmed.isEmpty()) {
            // تسجيل خروج: امسح الرمز المشفر والإجراءات المعلقة والطابور.
            editor.remove(KEY_TOKEN_CIPHER);
            editor.remove(KEY_TOKEN_LEGACY);
            editor.remove(KEY_TOKEN_SUB);
            editor.remove(KEY_PENDING_ACTION);
            editor.remove(KEY_QUEUE);
            AaniCallState.clearPendingAction();
        } else {
            String subject = tokenSubject(trimmed);
            String previousSubject = prefs(context).getString(KEY_TOKEN_SUB, "");
            boolean hadSession = !previousSubject.isEmpty()
                || prefs(context).contains(KEY_TOKEN_CIPHER)
                || !prefs(context).getString(KEY_TOKEN_LEGACY, "").isEmpty();
            if (hadSession && !subject.equals(previousSubject)) {
                // مستخدم جديد: لا تنفّذ إجراء أو تأكيداً عائداً إلى حساب سابق.
                editor.remove(KEY_PENDING_ACTION);
                editor.remove(KEY_QUEUE);
                AaniCallState.clearPendingAction();
            }
            if (subject.isEmpty()) {
                // رمز غير صالح: امسح subject القديم والرمز معه فلا تبقى هوية سابقة.
                editor.remove(KEY_TOKEN_CIPHER);
                editor.remove(KEY_TOKEN_LEGACY);
                editor.remove(KEY_TOKEN_SUB);
                editor.remove(KEY_PENDING_ACTION);
                editor.remove(KEY_QUEUE);
                AaniCallState.clearPendingAction();
            } else {
                String encrypted = encryptToken(trimmed);
                if (!encrypted.isEmpty()) {
                    editor.putString(KEY_TOKEN_CIPHER, encrypted);
                    editor.remove(KEY_TOKEN_LEGACY);
                } else {
                    // فشل Keystore نادر: لا نخزن الرمز كنص عادي؛ نمسح القديم.
                    editor.remove(KEY_TOKEN_CIPHER);
                    editor.remove(KEY_TOKEN_LEGACY);
                }
                editor.putString(KEY_TOKEN_SUB, subject);
            }
        }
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
        SharedPreferences store = prefs(context);
        String token = "";
        String encrypted = store.getString(KEY_TOKEN_CIPHER, null);
        if (encrypted != null) {
            token = decryptToken(encrypted);
        } else {
            // ترقية من نسخة قديمة مخزنة كنص عادي: تشفيرها فوراً ثم حذف النص.
            String legacy = store.getString(KEY_TOKEN_LEGACY, "");
            if (legacy != null && !legacy.isEmpty()) {
                String encryptedLegacy = encryptToken(legacy);
                SharedPreferences.Editor editor = store.edit();
                editor.remove(KEY_TOKEN_LEGACY);
                if (!encryptedLegacy.isEmpty()) {
                    editor.putString(KEY_TOKEN_CIPHER, encryptedLegacy);
                    editor.putString(KEY_TOKEN_SUB, tokenSubject(legacy));
                }
                editor.apply();
                token = encryptedLegacy.isEmpty() ? "" : legacy;
            }
        }
        String expected = store.getString(KEY_TOKEN_SUB, "");
        String valid = tokenForSubject(token, expected);
        if (!valid.isEmpty()) return valid;
        // رمز تالف أو subject مختلف عن المخزون: لا تُعِد رمز حساب سابق أبداً.
        if (!token.isEmpty()
            || store.contains(KEY_TOKEN_CIPHER)
            || store.contains(KEY_TOKEN_LEGACY)
            || (expected != null && !expected.isEmpty())) {
            store.edit()
                .remove(KEY_TOKEN_CIPHER)
                .remove(KEY_TOKEN_LEGACY)
                .remove(KEY_TOKEN_SUB)
                .apply();
        }
        return "";
    }

    private static int postRpc(Context context, String path, JSONObject body, String bearer) {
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
            return connection.getResponseCode();
        } catch (Exception error) {
            return -1;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static boolean ok(int code) {
        return code >= 200 && code < 300;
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

    private static java.util.List<String> readQueue(Context context) {
        java.util.List<String> result = new java.util.ArrayList<>();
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

    private static void writeQueue(Context context, java.util.List<String> hashes) {
        JSONArray array = new JSONArray();
        for (String hash : hashes) array.put(hash);
        prefs(context).edit().putString(KEY_QUEUE, array.toString()).apply();
    }

    private static boolean postDeliveryHash(Context context, String hash) {
        try {
            JSONObject body = new JSONObject();
            body.put("p_token_hash", hash);
            return ok(postRpc(context, "aani_confirm_message_delivery", body, null));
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
                java.util.List<String> queue = readQueue(app);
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
                java.util.List<String> queue = readQueue(app);
                if (queue.isEmpty()) return;
                java.util.List<String> remaining = new java.util.ArrayList<>();
                for (String hash : queue) {
                    if (!postDeliveryHash(app, hash)) remaining.add(hash);
                }
                writeQueue(app, remaining);
            }
        });
    }

    /** حفظ إجراء نظام مع call_id حتى ينفّذه React بعد استعادة الجلسة. */
    static void queuePendingAction(Context context, String action, String callId, String callerId) {
        try {
            JSONObject pending = new JSONObject();
            pending.put("action", action == null ? "" : action);
            pending.put("callId", callId == null ? "" : callId);
            pending.put("callerId", callerId == null ? "" : callerId);
            prefs(context).edit().putString(KEY_PENDING_ACTION, pending.toString()).apply();
        } catch (Exception ignored) {
            // لا يُفقد الإجراء في الذاكرة على الأقل.
        }
    }

    static JSONObject consumePersistedAction(Context context) {
        SharedPreferences store = prefs(context);
        String raw = store.getString(KEY_PENDING_ACTION, null);
        if (raw == null || raw.isEmpty()) return null;
        store.edit().remove(KEY_PENDING_ACTION).apply();
        try {
            return new JSONObject(raw);
        } catch (Exception error) {
            return null;
        }
    }

    private static void queueFromNative(Context context, String action, String callId, String callerId) {
        synchronized (AaniCallState.LOCK) {
            queuePendingAction(context, action, callId, callerId);
            AaniCallState.setPendingAction(action, callId, callerId, null);
        }
        NativeCallPlugin.dispatchPendingAction();
    }

    /**
     * رفض المكالمة من واجهة النظام. إن نجح الخادم فحسب يُعتبر منفذاً؛ وإن غاب
     * الرمز أو انتهت صلاحيته (401) أو فشل الاتصال يُسلَّم الإجراء إلى React
     * مع call_id بدل ادعاء النجاح.
     */
    static boolean declineCall(Context context, String callId, String callerId) {
        if (callId == null || callId.isEmpty()) return false;
        final Context app = context.getApplicationContext();
        String bearer = accessToken(app);
        if (bearer.isEmpty()) {
            queueFromNative(app, "decline", callId, callerId);
            return false;
        }
        try {
            JSONObject body = new JSONObject();
            body.put("p_call_id", callId);
            int code = postRpc(app, "aani_decline_call_session", body, bearer);
            if (ok(code)) return true;
        } catch (Exception ignored) {
            // يقع إلى تسليم الإجراء لـReact.
        }
        queueFromNative(app, "decline", callId, callerId);
        return false;
    }

    static boolean endCall(Context context, String callId, String callerId, String reason) {
        if (callId == null || callId.isEmpty()) return false;
        final Context app = context.getApplicationContext();
        String bearer = accessToken(app);
        if (bearer.isEmpty()) {
            queueFromNative(app, "end", callId, callerId);
            return false;
        }
        try {
            JSONObject body = new JSONObject();
            body.put("p_call_id", callId);
            body.put("p_reason", reason == null || reason.isEmpty() ? "ended" : reason);
            int code = postRpc(app, "aani_end_call_session", body, bearer);
            if (ok(code)) return true;
        } catch (Exception ignored) {
            // يقع إلى تسليم الإجراء لـReact.
        }
        queueFromNative(app, "end", callId, callerId);
        return false;
    }
}
