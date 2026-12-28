package com.aani.social;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.lang.ref.WeakReference;

/**
 * جسر المكالمات الأصلية على Android: يسلّم إجراء واجهة النظام (إشعار ملء
 * الشاشة: فتح/قبول/رفض) إلى React، ويحفظ جلسة المصادقة للأصلية. لا يعرض
 * واجهة مكالمة بنفسه؛ الواجهة داخل التطبيق تبقى واجهة CallManager.
 */
@CapacitorPlugin(name = "NativeCall")
public class NativeCallPlugin extends Plugin {
    private static WeakReference<NativeCallPlugin> instance = new WeakReference<>(null);

    @Override
    public void load() {
        instance = new WeakReference<>(this);
    }

    @PluginMethod
    public void consumePendingAction(PluginCall call) {
        AaniCallState.PendingAction pending;
        synchronized (AaniCallState.LOCK) {
            pending = AaniCallState.consumePendingAction();
            org.json.JSONObject persisted = AaniSupabase.consumePersistedAction(getContext());
            if (pending == null && persisted != null) {
                pending = new AaniCallState.PendingAction(
                    persisted.optString("action", null),
                    persisted.optString("callId", null),
                    persisted.optString("callerId", null),
                    persisted.optString("url", null)
                );
            }
        }
        JSObject result = new JSObject();
        result.put("action", pending == null ? JSONObject.NULL : toJson(pending));
        call.resolve(result);
    }

    @PluginMethod
    public void setAuthSession(PluginCall call) {
        AaniSupabase.setAuthSession(
            getContext(),
            call.getString("accessToken"),
            call.getString("supabaseUrl"),
            call.getString("supabaseKey")
        );
        call.resolve();
    }

    @PluginMethod
    public void getVoipToken(PluginCall call) {
        JSObject result = new JSObject();
        result.put("token", JSONObject.NULL);
        call.resolve(result);
    }

    /** إيقاف إشعار المكالمة وخدمتها عندما تنتهي المكالمة في React. */
    @PluginMethod
    public void endCall(PluginCall call) {
        String callId = call.getString("callId");
        Activity activity = getActivity();
        if (activity != null) {
            AaniCallNotifications.cancelCall(activity);
            activity.stopService(new android.content.Intent(activity, AaniCallService.class));
        }
        if (callId != null && callId.equals(AaniCallState.getActiveCallId())) {
            AaniCallState.setActiveCallId(null);
        }
        call.resolve();
    }

    private static JSObject toJson(AaniCallState.PendingAction pending) {
        JSObject object = new JSObject();
        if (pending.action != null) object.put("action", pending.action);
        if (pending.callId != null) object.put("callId", pending.callId);
        if (pending.callerId != null) object.put("callerId", pending.callerId);
        if (pending.url != null) object.put("url", pending.url);
        return object;
    }

    /** تنبيه React بوجود إجراء معلّق؛ التسليم الفعلي عبر consumePendingAction وحده. */
    static void dispatchPendingAction() {
        NativeCallPlugin plugin = instance.get();
        if (plugin == null) return;
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                JSObject object = new JSObject();
                object.put("pending", true);
                plugin.notifyListeners("callAction", object);
            } catch (Exception ignored) {
                // لا مستمع بعد: الإجراء يبقى محفوظاً حتى يستهلكه React.
            }
        });
    }
}
