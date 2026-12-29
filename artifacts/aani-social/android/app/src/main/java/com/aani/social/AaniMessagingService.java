package com.aani.social;

import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;

import java.util.Map;

/**
 * خدمة FCM الأصلية: ترث خدمة @capacitor/push-notifications (نفس onNewToken
 * وإرسال الأحداث لـJS) وتستبدلها على فلتر MESSAGING_EVENT، فلا خدمتان
 * متنافستان. المسؤوليات:
 *
 *   * المكالمة الواردة والتطبيق في الخلفية/مغلق: إشعار ملء الشاشة عبر خدمة
 *     أمامية phoneCall واحدة لكل call_id (لا تكرار)، وفتح التطبيق على call_id.
 *   * الرسائل: عرض الإشعار محلياً (الحمولة data-only عالية الأولوية)، ثم تأكيد
 *     التسليم إلى aani_confirm_message_delivery بتجزئة الرمز بعد العرض فعلاً.
 *   * بقية الأحداث: عرض الإشعار محلياً لأن حمولة Android الأصلية data-only.
 */
public class AaniMessagingService extends MessagingService {
    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        if (remoteMessage == null) return;
        Map<String, String> data = remoteMessage.getData();
        if (data == null || data.isEmpty()) return;
        Context context = getApplicationContext();
        String type = value(data.get("type"));
        String eventType = value(data.get("event_type"));
        boolean isCall = "call".equals(type) || "call".equals(eventType);

        if (isCall) {
            handleIncomingCall(context, data);
            return;
        }

        // عرض الإشعار أولاً: التأكيد لا يُرسل إلا بعد نجاح العرض.
        boolean shown = false;
        try {
            AaniCallNotifications.showMessage(context, data);
            shown = true;
        } catch (Exception error) {
            shown = false;
        }
        String deliveryToken = value(data.get("delivery_token"));
        String messageId = value(data.get("message_id"));
        if (shown && "message".equals(type) && !deliveryToken.isEmpty()) {
            AaniSupabase.confirmDelivery(context, deliveryToken, messageId);
        }
        AaniSupabase.flushPendingDeliveries(context);
    }

    private void handleIncomingCall(Context context, Map<String, String> data) {
        String callId = value(data.get("call_id"));
        if (callId.isEmpty()) return;
        // التطبيق في المقدمة: واجهة React (Realtime/Broadcast) هي المعروضة،
        // فلا ننشئ إشعار نظام مكرراً. وعند الخلفية/الإغلاق يظهر إشعار واحد.
        if (AaniCallState.appInForeground) return;
        String activeCallId = AaniCallState.getActiveCallId();
        if (callId.equals(activeCallId)) return;
        AaniCallState.setActiveCallId(callId);
        Intent service = new Intent(context, AaniCallService.class);
        service.putExtra(AaniCallNotifications.EXTRA_CALL_ID, callId);
        service.putExtra(AaniCallNotifications.EXTRA_CALLER_ID, value(data.get("sender_id")));
        service.putExtra("caller_name", value(data.get("actor_name")));
        service.putExtra("call_mode", value(data.get("mode")));
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(context, service);
            } else {
                context.startService(service);
            }
        } catch (Exception error) {
            // قيود بدء الخدمة الأمامية من الخلفية (Android 12+): ننشر الإشعار
            // مباشرةً بدل خسارة المكالمة.
            AaniCallNotifications.showIncomingCall(
                context,
                callId,
                value(data.get("sender_id")),
                value(data.get("actor_name")),
                value(data.get("mode"))
            );
        }
    }

    private static String value(String raw) {
        return raw == null ? "" : raw.trim();
    }
}
