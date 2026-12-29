import Foundation
import AVFoundation
import Capacitor

/**
 * جسر مسار صوت المكالمة على iOS (AVAudioSession).

 * البدء يهيّئ الجلسة لوضع مكالمة (playAndRecord + voiceChat) والمسار الافتراضي
 * سماعة الأذن الداخلية. تشغيل السبيكر يمر عبر overrideOutputAudioPort(.speaker)
 * وإيقافه يعيد .none. الإنهاء يعيد المسار الافتراضي ويعطّل الجلسة مع إعلام
 * التطبيقات الأخرى (CallKit وWebRTC يتشاركان الجلسة نفسها ولا تُستبدل).
 * لا يُعلن النجاح إلا بعد نجاح استدعاءات الجلسة فعلاً.
 */
@objc(CallAudioPlugin)
public class CallAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CallAudioPlugin"
    public let jsName = "CallAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setRoute", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reset", returnType: CAPPluginReturnPromise),
    ]

    @objc func setRoute(_ call: CAPPluginCall) {
        let route = call.getString("route") ?? "earpiece"
        let speakerOn = route == "speaker"
        DispatchQueue.main.async {
            let session = AVAudioSession.sharedInstance()
            do {
                try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth])
                try session.setActive(true)
                try session.overrideOutputAudioPort(speakerOn ? .speaker : .none)
                call.resolve(["route": speakerOn ? "speaker" : "earpiece"])
            } catch {
                call.reject("تعذر تحويل مخرج الصوت", "audio_route_failed", error)
            }
        }
    }

    @objc func reset(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let session = AVAudioSession.sharedInstance()
            try? session.overrideOutputAudioPort(.none)
            // لا تُعطّل جلسة يديرها CallKit أثناء مكالمة نشطة.
            if !NativeCallManager.shared.isCallActive() {
                try? session.setActive(false, options: [.notifyOthersOnDeactivation])
            }
            call.resolve()
        }
    }
}
