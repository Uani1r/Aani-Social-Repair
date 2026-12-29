package com.aani.social;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * أزرار واجهة النظام لإشعار المكالمة:
 *   * قبول: يفتح التطبيق على call_id الصحيح ويطلب قبول المكالمة (الضغط على
 *     الإشعار نفسه فتحٌ فقط وليس قبولاً). لا اتصال شبكي هنا: MainActivity
 *     يحفظ الإجراء ثم ينفّذه React.
 *   * رفض/إنهاء: ينفّذ RPC على خيط خلفي مع BroadcastReceiver.goAsync()، وينهي
 *     الحالة دائماً في finally. إن نجح RPC فحسب فلا يُعاد الإجراء إلى React؛
 *     وعند غياب الجلسة/401/فشل الشبكة يُحفظ الإجراء لاستكماله بعد استعادة الجلسة.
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
            Intent launch = new Intent(context, MainActivity.class);
            launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            launch.putExtra(AaniCallNotifications.EXTRA_CALL_ACTION, "accept");
            launch.putExtra(AaniCallNotifications.EXTRA_CALL_ID, callId);
            launch.putExtra(AaniCallNotifications.EXTRA_CALLER_ID, callerId);
            context.startActivity(launch);
            return;
        }
        if (!AaniCallNotifications.ACTION_CALL_DECLINE.equals(action)
            && !AaniCallNotifications.ACTION_CALL_END.equals(action)) {
            return;
        }
        final PendingResult pending = goAsync();
        final Context app = context.getApplicationContext();
        final String resolvedAction = action;
        AaniCallState.runBackground(() -> {
            try {
                if (AaniCallNotifications.ACTION_CALL_DECLINE.equals(resolvedAction)) {
                    AaniSupabase.declineCall(app, callId, callerId);
                } else {
                    AaniSupabase.endCall(app, callId, callerId, "ended");
                }
            } finally {
                // لا يبقى BroadcastReceiver معلّقاً أبداً، نجح الطلب أم فشل.
                pending.finish();
            }
        });
    }
}
