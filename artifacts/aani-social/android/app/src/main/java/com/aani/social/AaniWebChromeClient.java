package com.aani.social;

import android.net.Uri;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebChromeClient;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * WebChromeClient للتطبيق: يحفظ سلوك Capacitor الافتراضي كاملاً، ويضيف قيدين
 * عليه: الأصل الموثوق، والموارد التي يحتاجها التطبيق وحده.
 *
 * لماذا الوراثة لا الاستبدال: `BridgeWebChromeClient` هو المسؤول عن منتقي
 * الملفات ورفع الصور والفيديو (`onShowFileChooser` + FileProvider)، وعن حوارات
 * JS، وعن العرض ملء الشاشة، وعن طلب أذونات Android وقت التشغيل للكاميرا
 * والميكروفون والموقع. استبداله بـ WebChromeClient عادي يكسر اختيار الملفات
 * ورفع الوسائط داخل التطبيق. هنا نستدعي الأصل بعد فحص الأصل (origin) والموارد
 * فقط.
 *
 * القيد الأول: طلب الكاميرا/الميكروفون (`onPermissionRequest`) وطلب الموقع
 * (`onGeolocationPermissionsShowPrompt`) يُقبلان من أصل التطبيق الموثوق وحده
 * (https://localhost أو capacitor://localhost، وهو أصل الـWebView داخل التطبيق).
 * الأصل يُقارن كاملاً: المخطط والمضيف **والمنفذ** — فمنفذ غير افتراضي
 * (`https://localhost:8443` مثلاً) ليس أصل التطبيق ويُرفض. أي أصل آخر يُرفض
 * صراحةً، ولا تُمنح موارد WebView تلقائياً.
 *
 * القيد الثاني: الموارد المسموحة في `onPermissionRequest` هي الكاميرا
 * والميكروفون وحدهما (رفع صورة/فيديو وتسجيل الرسائل الصوتية). أي مورد آخر أو
 * غير معروف (MIDI، وسائط محمية، …) يُرفض الطلب كاملاً، فلا تُمنح موارد لا
 * يحتاجها التطبيق. وبعد القيدين تمرّ الطلبات إلى Capacitor الذي يطلب إذن
 * Android وقت التشغيل ويستدعي المستخدم، فلا تصبح الأذونات عامة لكل صفحة.
 */
public class AaniWebChromeClient extends BridgeWebChromeClient {

    /** أصل الـWebView داخل التطبيق (capacitor.config.ts: androidScheme=https). */
    private static final String TRUSTED_HOST = "localhost";

    /** Uri يعيد -1 عندما لا يُذكر منفذ في الأصل. */
    private static final int NO_PORT = -1;

    /** منفذ https الافتراضي: الأصل `https://localhost` بلا منفذ أو بـ443. */
    private static final int HTTPS_PORT = 443;

    /** منفذ capacitor الافتراضي: الأصل `capacitor://localhost` بلا منفذ أو بـ80. */
    private static final int CAPACITOR_PORT = 80;

    /**
     * الموارد الوحيدة التي يحتاجها التطبيق من WebView. ما عداها (مثل
     * RESOURCE_MIDI_SYSEX أو RESOURCE_PROTECTED_MEDIA_ID) مرفوض صراحةً.
     */
    private static final Set<String> SUPPORTED_RESOURCES = new HashSet<>(Arrays.asList(
        PermissionRequest.RESOURCE_VIDEO_CAPTURE,
        PermissionRequest.RESOURCE_AUDIO_CAPTURE
    ));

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
        if (!hasOnlySupportedResources(request.getResources())) {
            // مورد غير مطلوب أو غير معروف: رفض الطلب كاملاً، فلا منح جزئي ولا
            // تجاوز لفحوص Capacitor الأمنية.
            request.deny();
            return;
        }
        // الأصل موثوق والموارد مطلوبة: المسار الافتراضي في Capacitor يطلب إذن
        // Android وقت التشغيل ويمنح الموارد عند الموافقة وحدها.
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
     * هل موارد الطلب كلها من الموارد المطلوبة (وواحد على الأقل)؟
     * طلب بلا موارد أو بمورد غير معروف يُعامل كطلب غير مطلوب.
     */
    private static boolean hasOnlySupportedResources(String[] resources) {
        if (resources == null || resources.length == 0) {
            return false;
        }
        for (String resource : resources) {
            if (resource == null || !SUPPORTED_RESOURCES.contains(resource)) {
                return false;
            }
        }
        return true;
    }

    /**
     * هل الأصل أصل التطبيق الموثوق؟ يُقبل `https` أو `capacitor` مع المضيف
     * `localhost` **والمنفذ الافتراضي وحده** (بلا منفذ، أو 443 لـhttps و80
     * لـcapacitor)، فلا تُقبل صفحات خارجية ولا مضيفات أخرى ولا منفذ غير موثوق
     * مثل `https://localhost:8443`.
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
        final int port = origin.getPort();
        if ("https".equals(scheme)) {
            return isDefaultPort(port, HTTPS_PORT);
        }
        if ("capacitor".equals(scheme)) {
            return isDefaultPort(port, CAPACITOR_PORT);
        }
        return false;
    }

    /** منفذ الأصل الافتراضي للمخطط وحده (أو بلا منفذ أصلاً). */
    private static boolean isDefaultPort(int port, int schemePort) {
        return port == NO_PORT || port == schemePort;
    }
}
