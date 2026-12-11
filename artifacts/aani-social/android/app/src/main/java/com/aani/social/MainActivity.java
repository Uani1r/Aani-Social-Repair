package com.aani.social;

import android.os.Bundle;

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
        super.onCreate(savedInstanceState);
        // WebChromeClient مخصّص يرث سلوك Capacitor كاملاً ويقيّد طلبات الكاميرا
        // والميكروفون والموقع بأصل التطبيق الموثوق وحده (AaniWebChromeClient).
        getBridge().getWebView().setWebChromeClient(new AaniWebChromeClient(getBridge()));
    }
}
