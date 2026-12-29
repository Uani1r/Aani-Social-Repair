import UIKit
import Capacitor

/**
 * ViewController الخاص بالتطبيق: يسجّل الإضافات المحلية في Capacitor 8 عبر
 * registerPluginInstance داخل capacitorDidLoad (لا يكفي وجود ملف Swift في الهدف).
 * يُستخدم من Main.storyboard ومن SceneDelegate.
 */
open class AaniBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(CallAudioPlugin())
        bridge?.registerPluginInstance(NativeCallPlugin())
    }
}
