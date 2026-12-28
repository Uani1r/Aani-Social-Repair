package com.aani.social;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * أزرار واجهة النظام لإشعار المكالمة:
 *   * قبول: يفتح التطبيق على call_id الصحيح ويطلب قبول المكالمة (الضغط على
 *     الإشعار نفسه فتحٌ فقط وليس قبولاً).
 *   * رفض: يرفض الجلسة على الخادم بجلسة المستخدم المحفوظة ويغلق الإشعار.
 */
public class AaniCallActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        String callId = intent.getStringExtra(AaniCallNotifications.EXTRA_CALL_ID);
        String callerId = intent.getStringExtra(AaniCallNotifications.EXTRA_CALLER_ID);
        if (callId == null || callId.isEmpty()) return;
        context.stopService(new Intent(context, AaniCallService.class));
        AaniCallNotifications.cancelCall(context);
        if (AaniCallNotifications.ACTION_CALL_ACCEPT.equals(action)) {
            AaniCallState.setPendingAction("accept", callId, callerId, null);
            Intent launch = new Intent(context, MainActivity.class);
            launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            launch.putExtra(AaniCallNotifications.EXTRA_CALL_ACTION, "accept");
            launch.putExtra(AaniCallNotifications.EXTRA_CALL_ID, callId);
            launch.putExtra(AaniCallNotifications.EXTRA_CALLER_ID, callerId);
            context.startActivity(launch);
            return;
        }
        if (AaniCallNotifications.ACTION_CALL_DECLINE.equals(action)) {
            AaniCallState.setPendingAction("decline", callId, callerId, null);
            NativeCallPlugin.dispatchPendingAction();
            AaniSupabase.declineCall(context, callId);
            return;
        }
        if (AaniCallNotifications.ACTION_CALL_END.equals(action)) {
            AaniCallState.setPendingAction("end", callId, callerId, null);
            NativeCallPlugin.dispatchPendingAction();
            AaniSupabase.endCall(context, callId, "ended");
        }
    }
}
