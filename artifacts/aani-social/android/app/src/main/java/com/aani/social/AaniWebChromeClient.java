package com.aani.social;

import android.net.Uri;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

/**
 * WebChromeClient للتطبيق: يحفظ سلوك Capacitor الافتراضي كاملاً، ويضيف قيداً
 * واحداً عليه.
 *
 * لماذا الوراثة لا الاستبدال: `BridgeWebChromeClient` هو المسؤول عن منتقي
 * الملفات ورفع الصور والفيديو (`onShowFileChooser` + FileProvider)، وعن حوارات
 * JS، وعن العرض ملء الشاشة، وعن طلب أذونات Android وقت التشغيل للكاميرا
 * والميكروفون والموقع. استبداله بـ WebChromeClient عادي يكسر اختيار الملفات
 * ورفع الوسائط داخل التطبيق. هنا نستدعي الأصل بعد فحص الأصل (origin) فقط.
 *
 * القيد: طلب الكاميرا/الميكروفون (`onPermissionRequest`) وطلب الموقع
 * (`onGeolocationPermissionsShowPrompt`) يُقبلان من أصل التطبيق الموثوق وحده
 * (https://localhost أو capacitor://localhost، وهو أصل الـWebView داخل التطبيق).
 * أي أصل آخر يُرفض صراحةً، ولا تُمنح موارد WebView تلقائياً. وبعد التحقق من
 * الأصل تمرّ الطلبات إلى Capacitor الذي يطلب إذن Android ويستدعي المستخدم،
 * فلا تصبح الأذونات عامة لكل صفحة.
 */
public class AaniWebChromeClient extends BridgeWebChromeClient {

    /** أصل الـWebView داخل التطبيق (capacitor.config.ts: androidScheme=https). */
    private static final String TRUSTED_HOST = "localhost";

    public AaniWebChromeClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public void onPermissionRequest(final PermissionRequest request) {
        if (request == null) {
            return;
        }
        if (!isTrustedOrigin(request.getOrigin())) {
            // أصل غير موثوق: لا كاميرا ولا ميكروفون، ولو منح المستخدم الإذن سابقاً.
            request.deny();
            return;
        }
        // الأصل موثوق: المسار الافتراضي في Capacitor يطلب إذن Android وقت
        // التشغيل ويمنح الموارد عند الموافقة وحدها.
        super.onPermissionRequest(request);
    }

    @Override
    public void onGeolocationPermissionsShowPrompt(
        String origin,
        GeolocationPermissions.Callback callback
    ) {
        if (callback == null) {
            return;
        }
        if (!isTrustedOrigin(Uri.parse(origin))) {
            // أصل غير موثوق: لا موقع، ولا حفظ للإذن.
            callback.invoke(origin, false, false);
            return;
        }
        // الأصل موثوق: Capacitor يطلب ACCESS_COARSE/FINE_LOCATION وقت التشغيل.
        super.onGeolocationPermissionsShowPrompt(origin, callback);
    }

    /**
     * هل الأصل أصل التطبيق الموثوق؟ يُقبل `https` أو `capacitor` مع المضيف
     * `localhost` وحده، فلا تُقبل صفحات خارجية ولا مضيفات أخرى.
     */
    private static boolean isTrustedOrigin(Uri origin) {
        if (origin == null) {
            return false;
        }
        final String scheme = origin.getScheme();
        final String host = origin.getHost();
        if (scheme == null || host == null || !TRUSTED_HOST.equals(host)) {
            return false;
        }
        return "https".equals(scheme) || "capacitor".equals(scheme);
    }
}
