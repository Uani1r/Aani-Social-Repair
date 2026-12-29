import UIKit
import Capacitor

/**
 * ViewController الخاص بالتطبيق: يسجّل الإضافات المحلية في Capacitor 8 عبر
 * registerPluginInstance داخل capacitorDidLoad (لا يكفي وجود ملف Swift في الهدف).
 * يُستخدم من Main.storyboard ومن SceneDelegate.
 */
open class AaniBridgeViewController: CAPBridgeViewController {
    /**
     * خلفية سوداء للنافذة والـWebView خلف Safe Area العلوية والسفلية.
     * المحتوى يبقى مسؤولاً عن ألوانه وحشواته (viewport-fit=cover + safe-area)،
     * فلا تُلغى Safe Area ولا يتغيّر أي سلوك لدورة حياة Capacitor.
     */
    private func applyDarkSystemBackground() {
        let background = UIColor.black
        view.backgroundColor = background
        webView?.backgroundColor = background
        webView?.scrollView.backgroundColor = background
    }

    override open func viewDidLoad() {
        super.viewDidLoad()
        applyDarkSystemBackground()
    }

    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        applyDarkSystemBackground()
        bridge?.registerPluginInstance(CallAudioPlugin())
        bridge?.registerPluginInstance(NativeCallPlugin())
    }
}
