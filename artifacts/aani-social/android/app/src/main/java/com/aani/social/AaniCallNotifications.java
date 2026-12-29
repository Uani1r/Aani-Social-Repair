package com.aani.social;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;

/**
 * إشعارات التطبيق الأصلية على Android: قناة عالية الأهمية للمكالمات مع
 * full-screen intent وأزرار قبول/رفض، وقناة للرسائل وبقية الإشعارات. إشعار
 * المكالمة واحد لكل call_id (نفس المعرّف) فلا يتكرر عند وصول Push مكرر.
 */
final class AaniCallNotifications {
    static final String CHANNEL_CALLS = "aani_calls_v1";
    static final String CHANNEL_MESSAGES = "aani_messages_v1";
    static final int CALL_NOTIFICATION_ID = 71001;
    static final String EXTRA_CALL_ACTION = "aani_call_action";
    static final String EXTRA_CALL_ID = "aani_call_id";
    static final String EXTRA_CALLER_ID = "aani_caller_id";
    static final String EXTRA_NOTIFICATION_URL = "aani_notification_url";
    static final String ACTION_CALL_ACCEPT = "com.aani.social.action.CALL_ACCEPT";
    static final String ACTION_CALL_DECLINE = "com.aani.social.action.CALL_DECLINE";
    static final String ACTION_CALL_END = "com.aani.social.action.CALL_END";

    private AaniCallNotifications() {}

    static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel calls = new NotificationChannel(
            CHANNEL_CALLS,
            "المكالمات",
            NotificationManager.IMPORTANCE_HIGH
        );
        calls.setDescription("إشعار المكالمات الواردة");
        calls.enableVibration(true);
        calls.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        Uri ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        AudioAttributes ringAttributes = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        calls.setSound(ringtone, ringAttributes);
        manager.createNotificationChannel(calls);

        NotificationChannel messages = new NotificationChannel(
            CHANNEL_MESSAGES,
            "الإشعارات",
            NotificationManager.IMPORTANCE_HIGH
        );
        messages.setDescription("إشعارات الرسائل والتفاعلات");
        messages.enableVibration(true);
        manager.createNotificationChannel(messages);
    }

    private static boolean canUseFullScreenIntent(Context context) {
        if (Build.VERSION.SDK_INT < 34) return true;
        try {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            return manager == null || manager.canUseFullScreenIntent();
        } catch (Exception error) {
            return true;
        }
    }

    private static PendingIntent openAppIntent(
        Context context,
        String action,
        String callId,
        String callerId,
        String url,
        int requestCode
    ) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (action != null) intent.putExtra(EXTRA_CALL_ACTION, action);
        if (callId != null) intent.putExtra(EXTRA_CALL_ID, callId);
        if (callerId != null) intent.putExtra(EXTRA_CALLER_ID, callerId);
        if (url != null) intent.putExtra(EXTRA_NOTIFICATION_URL, url);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(context, requestCode, intent, flags);
    }

    private static PendingIntent actionIntent(
        Context context,
        String broadcastAction,
        String callId,
        String callerId,
        int requestCode
    ) {
        Intent intent = new Intent(context, AaniCallActionReceiver.class);
        intent.setAction(broadcastAction);
        intent.putExtra(EXTRA_CALL_ID, callId);
        intent.putExtra(EXTRA_CALLER_ID, callerId);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(context, requestCode, intent, flags);
    }

    static Notification buildIncomingCall(
        Context context,
        String callId,
        String callerId,
        String callerName,
        String mode
    ) {
        ensureChannels(context);
        String safeCallId = callId == null ? "" : callId;
        String safeCallerId = callerId == null ? "" : callerId;
        String title = callerName == null || callerName.trim().isEmpty() ? "مكالمة واردة" : callerName.trim();
        String body = "video".equals(mode) ? "مكالمة فيديو واردة" : "مكالمة صوتية واردة";
        int callHash = safeCallId.hashCode();
        PendingIntent contentIntent = openAppIntent(context, "open", safeCallId, safeCallerId, null, callHash);
        PendingIntent acceptIntent = actionIntent(context, ACTION_CALL_ACCEPT, safeCallId, safeCallerId, callHash ^ 0x11);
        PendingIntent declineIntent = actionIntent(context, ACTION_CALL_DECLINE, safeCallId, safeCallerId, callHash ^ 0x22);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_stat_aani)
            .setContentTitle(title)
            .setContentText(body)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(contentIntent)
            .setTimeoutAfter(50_000)
            .addAction(0, "قبول", acceptIntent)
            .addAction(0, "رفض", declineIntent);
        if (canUseFullScreenIntent(context)) {
            builder.setFullScreenIntent(contentIntent, true);
        }
        return builder.build();
    }

    static void showIncomingCall(
        Context context,
        String callId,
        String callerId,
        String callerName,
        String mode
    ) {
        ensureChannels(context);
        Notification notification = buildIncomingCall(context, callId, callerId, callerName, mode);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        manager.notify(CALL_NOTIFICATION_ID, notification);
    }

    static void cancelCall(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.cancel(CALL_NOTIFICATION_ID);
    }

    static void showMessage(Context context, java.util.Map<String, String> data) {
        ensureChannels(context);
        String title = valueOr(data.get("title"), "آني");
        String body = valueOr(data.get("body"), "");
        String url = valueOr(data.get("url"), "/feed");
        String tag = valueOr(
            data.get("event_id"),
            valueOr(data.get("message_id"), valueOr(data.get("call_id"), valueOr(data.get("reference_id"), "general")))
        );
        int requestCode = tag.hashCode();
        PendingIntent contentIntent = openAppIntent(context, "open", null, null, url, requestCode);
        String notificationId = data.get("notification_id");
        if (notificationId != null && !notificationId.isEmpty()) {
            url = appendQuery(url, "pushNotificationId", notificationId);
            contentIntent = openAppIntent(context, "open", null, null, url, requestCode);
        }
        Notification notification = new NotificationCompat.Builder(context, CHANNEL_MESSAGES)
            .setSmallIcon(R.drawable.ic_stat_aani)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setContentIntent(contentIntent)
            .build();
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager != null) manager.notify("aani-event-" + tag, requestCode, notification);
    }

    private static String appendQuery(String url, String key, String value) {
        String separator = url.contains("?") ? "&" : "?";
        return url + separator + key + "=" + android.net.Uri.encode(value);
    }

    private static String valueOr(String value, String fallback) {
        return value == null || value.trim().isEmpty() ? fallback : value;
    }
}
