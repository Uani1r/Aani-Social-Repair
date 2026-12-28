import Foundation
import Capacitor

/**
 * جسر المكالمات الأصلية على iOS: يسلّم إجراءات CallKit (قبول/رفض/إنهاء/فتح)
 * إلى React، ويعرّض رمز PushKit VoIP للتسجيل في device_tokens، ويحفظ رمز جلسة
 * المستخدم كي تستطيع الأصلية رفض/إنهاء المكالمة على الخادم بلا React.
 */
@objc(NativeCallPlugin)
public class NativeCallPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeCallPlugin"
    public let jsName = "NativeCall"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "consumePendingAction", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setAuthSession", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getVoipToken", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "endCall", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resolveCallAnswer", returnType: CAPPluginReturnPromise),
    ]

    private static weak var sharedInstance: NativeCallPlugin?
    private static let lock = NSLock()
    private static var pendingAction: [String: Any]?
    private static var voipToken: String?

    override public func load() {
        NativeCallPlugin.sharedInstance = self
        if let token = NativeCallPlugin.voipToken {
            DispatchQueue.main.async { self.notifyListeners("voipToken", data: ["token": token]) }
        }
    }

    @objc func consumePendingAction(_ call: CAPPluginCall) {
        NativeCallPlugin.lock.lock()
        var pending = NativeCallPlugin.pendingAction
        NativeCallPlugin.pendingAction = nil
        NativeCallPlugin.lock.unlock()
        if pending == nil {
            pending = NativeSupabase.consumePersistedAction()
        }
        if let pending = pending {
            call.resolve(["action": pending])
        } else {
            call.resolve(["action": NSNull()])
        }
    }

    /** يمسح الإجراء المعلّق في الذاكرة عند تسجيل الخروج أو تبديل الحساب. */
    static func clearPendingAction() {
        lock.lock()
        pendingAction = nil
        lock.unlock()
    }

    @objc func resolveCallAnswer(_ call: CAPPluginCall) {
        let callId = call.getString("callId") ?? ""
        let accepted = call.getBool("accepted") ?? false
        NativeCallManager.shared.resolveAnswer(callId: callId, accepted: accepted)
        call.resolve()
    }

    @objc func setAuthSession(_ call: CAPPluginCall) {
        // null من JavaScript يصل nil هنا، وsetAuthSession يعامله كتسجيل خروج صريح.
        NativeSupabase.setAuthSession(
            accessToken: call.getString("accessToken") ?? "",
            supabaseUrl: call.getString("supabaseUrl"),
            supabaseKey: call.getString("supabaseKey")
        )
        call.resolve()
    }

    @objc func getVoipToken(_ call: CAPPluginCall) {
        let token = NativeCallPlugin.voipToken ?? UserDefaults.standard.string(forKey: "aani_voip_token")
        if let token = token, !token.isEmpty {
            NativeCallPlugin.voipToken = token
            call.resolve(["token": token])
        } else {
            call.resolve(["token": NSNull()])
        }
    }

    @objc func endCall(_ call: CAPPluginCall) {
        let callId = call.getString("callId") ?? ""
        NativeCallManager.shared.endCall(callId: callId)
        call.resolve()
    }

    /** إجراء من CallKit يُحفظ ويُرسل لمستمع React إن كان محمّلاً. */
    static func deliverAction(_ action: [String: Any]) {
        lock.lock()
        pendingAction = action
        lock.unlock()
        guard let plugin = sharedInstance else {
            // لا React بعد (بدء بارد): احفظ الإجراء مع call_id ليُقرأ لاحقاً.
            let actionName = action["action"] as? String ?? ""
            let callId = action["callId"] as? String ?? ""
            let callerId = action["callerId"] as? String ?? ""
            if !callId.isEmpty {
                NativeSupabase.queuePendingAction(action: actionName, callId: callId, callerId: callerId)
            }
            return
        }
        DispatchQueue.main.async {
            plugin.notifyListeners("callAction", data: action)
        }
    }

    /** واجهة النظام تعرض المكالمة الواردة (CallKit) فلا تُكرر واجهة داخل التطبيق. */
    static func deliverIncomingPresented(callId: String) {
        guard let plugin = sharedInstance else { return }
        DispatchQueue.main.async {
            plugin.notifyListeners("incomingCallPresented", data: ["callId": callId])
        }
    }

    static func setVoipToken(_ token: String) {
        voipToken = token
        UserDefaults.standard.set(token, forKey: "aani_voip_token")
        guard let plugin = sharedInstance else { return }
        DispatchQueue.main.async {
            plugin.notifyListeners("voipToken", data: ["token": token])
        }
    }
}
