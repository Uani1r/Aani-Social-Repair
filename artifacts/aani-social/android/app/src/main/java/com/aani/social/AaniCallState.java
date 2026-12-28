package com.aani.social;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * حالة مشتركة رفيعة بين خدمة FCM والنشاط والإضافة الأصلية: الإجراء المعلّق من
 * واجهة النظام (قبول/رفض/فتح إشعار)، المكالمة النشطة المعروضة في الإشعار، وهل
 * التطبيق في المقدمة الآن. لا تُستخدم لعرض واجهة React نفسها.
 */
final class AaniCallState {
    private static final Object LOCK = new Object();
    private static String pendingAction;
    private static String pendingCallId;
    private static String pendingCallerId;
    private static String pendingUrl;
    private static volatile String activeCallId;
    static volatile boolean appInForeground = false;

    private AaniCallState() {}

    static void setPendingAction(String action, String callId, String callerId, String url) {
        synchronized (LOCK) {
            pendingAction = action;
            pendingCallId = callId;
            pendingCallerId = callerId;
            pendingUrl = url;
        }
    }

    /** يمسح الإجراء المعلّق في الذاكرة عند تسجيل الخروج أو تبديل الحساب. */
    static void clearPendingAction() {
        synchronized (LOCK) {
            pendingAction = null;
            pendingCallId = null;
            pendingCallerId = null;
            pendingUrl = null;
        }
    }

    static boolean hasPendingAction() {
        synchronized (LOCK) {
            return pendingAction != null || pendingUrl != null;
        }
    }

    /** يقرأ الإجراء المعلّق ويمسحه؛ يعيد null إن لم يوجد شيء. */
    static PendingAction consumePendingAction() {
        synchronized (LOCK) {
            if (pendingAction == null && pendingUrl == null) return null;
            PendingAction action = new PendingAction(pendingAction, pendingCallId, pendingCallerId, pendingUrl);
            pendingAction = null;
            pendingCallId = null;
            pendingCallerId = null;
            pendingUrl = null;
            return action;
        }
    }

    static String getActiveCallId() {
        return activeCallId;
    }

    static void setActiveCallId(String callId) {
        activeCallId = callId;
    }

    static final class PendingAction {
        final String action;
        final String callId;
        final String callerId;
        final String url;

        PendingAction(String action, String callId, String callerId, String url) {
            this.action = action;
            this.callId = callId;
            this.callerId = callerId;
            this.url = url;
        }
    }

    static void runBackground(Runnable work) {
        ExecutorHolder.EXECUTOR.execute(() -> {
            try {
                work.run();
            } catch (Exception ignored) {
                // المهام الخلفية لا تُسقط التطبيق أبداً.
            }
        });
    }

    private static final class ExecutorHolder {
        static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

        private ExecutorHolder() {}
    }
}
