package com.aani.social;

import android.app.Notification;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * خدمة أمامية قصيرة العمر لنوع phoneCall أثناء رنين المكالمة الواردة: تُبقي
 * العملية حيّة وتنشر إشعار المكالمة نفسه (بنفس المعرّف) مع full-screen intent
 * وأزرار النظام. تُنهى عند القبول/الرفض أو بعد مهلة الرنين.
 */
public class AaniCallService extends Service {
    private static final long RING_TIMEOUT_MS = 50_000L;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable timeout;
    private String callId;

    @Override
    public void onCreate() {
        super.onCreate();
        AaniCallNotifications.ensureChannels(this);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        callId = intent.getStringExtra(AaniCallNotifications.EXTRA_CALL_ID);
        String callerId = intent.getStringExtra(AaniCallNotifications.EXTRA_CALLER_ID);
        String callerName = intent.getStringExtra("caller_name");
        String mode = intent.getStringExtra("call_mode");
        if (callId == null || callId.isEmpty()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        AaniCallState.setActiveCallId(callId);
        Notification notification = AaniCallNotifications.buildIncomingCall(this, callId, callerId, callerName, mode);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    AaniCallNotifications.CALL_NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL
                );
            } else {
                startForeground(AaniCallNotifications.CALL_NOTIFICATION_ID, notification);
            }
        } catch (Exception error) {
            // فشل نوع الخدمة الأمامية (صلاحية مسحوبة مثلاً) لا يُسقط الإشعار:
            // يُنشر الإشعار وحده ثم تُنهى الخدمة.
            AaniCallNotifications.showIncomingCall(this, callId, callerId, callerName, mode);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (timeout != null) handler.removeCallbacks(timeout);
        timeout = () -> {
            AaniCallNotifications.cancelCall(AaniCallService.this);
            if (callId != null && callId.equals(AaniCallState.getActiveCallId())) {
                AaniCallState.setActiveCallId(null);
            }
            stopSelf();
        };
        handler.postDelayed(timeout, RING_TIMEOUT_MS);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        if (timeout != null) handler.removeCallbacks(timeout);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
            // الخدمة قد تكون أُوقفت من النظام.
        }
        if (callId != null && callId.equals(AaniCallState.getActiveCallId())) {
            AaniCallState.setActiveCallId(null);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
