package com.aani.social;

import android.content.Intent;
import android.os.Bundle;

import androidx.core.view.WindowCompat;

import com.getcapacitor.BridgeActivity;

/**
 * MainActivity: يبقى BridgeActivity كما هو (الجسر ومنتقي الملفات ودورة حياة
 * الـWebView كلها من Capacitor)، ويُركَّب WebChromeClient مخصّص بعده فقط.
 *
 * التركيب بعد `super.onCreate` ضروري: الجسر والـWebView يُنشآن داخل
 * `BridgeActivity.onCreate`، والاستبدال قبله يستبدل لا شيء.
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // جسر إعدادات الموقع الأصلي يُسجَّل قبل إنشاء الجسر (Capacitor 8).
        registerPlugin(AaniLocationSettingsPlugin.class);
        // جسر مسار صوت المكالمة (سماعة الأذن/مكبر الصوت) يُسجَّل قبل الجسر أيضاً.
        registerPlugin(CallAudioPlugin.class);
        // جسر إجراءات المكالمة الأصلية (إشعار ملء الشاشة) يُسجَّل قبل الجسر.
        registerPlugin(NativeCallPlugin.class);        // إجراء من إشعار فتح التطبيق (بارد): يُحفظ حتى يقرأه React بعد التحميل.
        handleIntent(getIntent(), false);
        // Edge-to-Edge على كل الإصدارات المدعومة: يُلغي حشوة النظام عن محتوى
        // الـWebView ويجعل شريط الحالة وشريط التنقل شفافين بلا حواف رمادية.
        // معالجة الـWindow Insets تبقى لـSystemBars في Capacitor وحده.
        WindowCompat.enableEdgeToEdge(getWindow());
        super.onCreate(savedInstanceState);
        // WebChromeClient مخصّص يرث سلوك Capacitor كاملاً ويقيّد طلبات الكاميرا
        // والميكروفون والموقع بأصل التطبيق الموثوق وحده (AaniWebChromeClient).
        getBridge().getWebView().setWebChromeClient(new AaniWebChromeClient(getBridge()));
        // إعادة أي تأكيدات تسليم رسائل معلّقة من محاولة سابقة.
        AaniSupabase.flushPendingDeliveries(getApplicationContext());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        // التطبيق يعمل الآن: أبلغ React بالإجراء فوراً بدل انتظار الاستيقاظ.
        handleIntent(intent, true);
    }

    @Override
    public void onResume() {
        super.onResume();
        AaniCallState.appInForeground = true;
        AaniSupabase.flushPendingDeliveries(getApplicationContext());
    }

    @Override
    public void onPause() {
        AaniCallState.appInForeground = false;
        super.onPause();
    }

    private void handleIntent(Intent intent, boolean dispatchNow) {
        if (intent == null) return;
        String callAction = intent.getStringExtra(AaniCallNotifications.EXTRA_CALL_ACTION);
        String callId = intent.getStringExtra(AaniCallNotifications.EXTRA_CALL_ID);
        String callerId = intent.getStringExtra(AaniCallNotifications.EXTRA_CALLER_ID);
        String url = intent.getStringExtra(AaniCallNotifications.EXTRA_NOTIFICATION_URL);
        boolean hasCallAction = callAction != null && !callAction.isEmpty();
        boolean hasUrl = url != null && !url.isEmpty();
        boolean hasCall = callId != null && !callId.isEmpty();
        if (!hasCallAction && !hasUrl && !hasCall) return;
        synchronized (AaniCallState.LOCK) {
            AaniCallState.setPendingAction(
                hasCallAction ? callAction : "open",
                hasCall ? callId : null,
                callerId,
                hasUrl ? url : null
            );
            if (hasCallAction || hasCall) {
                AaniSupabase.queuePendingAction(this, hasCallAction ? callAction : "open", hasCall ? callId : null, callerId);
            }
        }
        // تنظيف الإضافات كي لا يُعاد تطبيق الإجراء نفسه في onNewIntent لاحق.
        intent.removeExtra(AaniCallNotifications.EXTRA_CALL_ACTION);
        intent.removeExtra(AaniCallNotifications.EXTRA_CALL_ID);
        intent.removeExtra(AaniCallNotifications.EXTRA_CALLER_ID);
        intent.removeExtra(AaniCallNotifications.EXTRA_NOTIFICATION_URL);
        if (dispatchNow) NativeCallPlugin.dispatchPendingAction();
    }
}
