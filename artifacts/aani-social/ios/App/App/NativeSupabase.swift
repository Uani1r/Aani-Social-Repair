import Foundation
import CryptoKit

/**
 * نداءات Supabase من الكود الأصلي على iOS (بلا React ولا جلسة WebView):
 * تأكيد تسليم الرسالة من رمز الإشعار، ورفض/إنهاء المكالمة من CallKit.
 * المفتاح العام (publishable) فقط، والرمز الخام لا يُرسل أبداً بل SHA-256 hex.
 *
 * رمز جلسة المستخدم يُحفظ في Keychain (خدمة مستقلة عن UserDefaults) ولا يُخزن
 * أي سر خادم في التطبيق. منطق الجلسة في NativeAuthSession.swift كي يُختبر
 * بطبقة Keychain محاكية لأخطاء Security Framework. عند غياب الرمز أو انتهاء
 * صلاحيته (401) يُحفظ إجراء النظام مع call_id ليتمّه React بعد استعادة الجلسة.
 */
enum NativeSupabase {
    private static let session = NativeAuthSessionStore(
        keychain: SystemNativeKeychain(
            service: "com.aani.social.nativecall",
            account: "access_token"
        ),
        defaults: .standard,
        onClearPendingAction: { NativeCallPlugin.clearPendingAction() }
    )

    private static var baseUrl: String { session.baseUrl }
    private static var publicKey: String { session.publicKey }
    private static var accessToken: String? { session.accessToken }

    static func setAuthSession(accessToken: String?, supabaseUrl: String?, supabaseKey: String?) {
        session.setAuthSession(
            accessToken: accessToken,
            supabaseUrl: supabaseUrl,
            supabaseKey: supabaseKey
        )
    }

    static func queuePendingAction(action: String, callId: String, callerId: String) {
        session.queuePendingAction(action: action, callId: callId, callerId: callerId)
    }

    static func consumePersistedAction() -> [String: Any]? {
        session.consumePersistedAction()
    }

    static func postRpc(
        path: String,
        body: [String: Any],
        bearer: String?,
        completion: ((Bool) -> Void)? = nil
    ) {
        guard let url = URL(string: baseUrl + "/rest/v1/rpc/" + path) else {
            completion?(false)
            return
        }
        guard let payload = try? JSONSerialization.data(withJSONObject: body) else {
            completion?(false)
            return
        }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "POST"
        request.httpBody = payload
        request.setValue(publicKey, forHTTPHeaderField: "apikey")
        request.setValue("Bearer " + (bearer ?? publicKey), forHTTPHeaderField: "authorization")
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue("application/json", forHTTPHeaderField: "accept")
        URLSession.shared.dataTask(with: request) { _, response, error in
            let ok = error == nil && ((response as? HTTPURLResponse)?.statusCode ?? 0) / 100 == 2
            completion?(ok)
        }.resume()
    }

    static func sha256Hex(_ value: String) -> String {
        let digest = SHA256.hash(data: Data(value.utf8))
        return digest.map { String(format: "%02x", $0) }.joined()
    }

    private static func postDeliveryHash(_ hash: String, completion: @escaping (Bool) -> Void) {
        postRpc(path: "aani_confirm_message_delivery", body: ["p_token_hash": hash], bearer: nil, completion: completion)
    }

    /** تأكيد وصول الإشعار إلى امتداد الخدمة (لا إثبات عرض مرئي ولا قراءة). */
    static func confirmDelivery(token: String, completion: @escaping (Bool) -> Void) {
        let trimmed = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            completion(false)
            return
        }
        let hash = sha256Hex(trimmed)
        var queue = session.readQueue()
        if !queue.contains(hash) { queue.append(hash) }
        session.writeQueue(queue)
        postDeliveryHash(hash) { ok in
            if ok {
                var latest = session.readQueue()
                latest.removeAll { $0 == hash }
                session.writeQueue(latest)
            }
            completion(ok)
        }
    }

    static func flushPendingDeliveries() {
        let queue = session.readQueue()
        guard !queue.isEmpty else { return }
        for hash in queue {
            postDeliveryHash(hash) { ok in
                if ok {
                    var latest = session.readQueue()
                    latest.removeAll { $0 == hash }
                    session.writeQueue(latest)
                }
            }
        }
    }

    private static func finishOrQueue(action: String, callId: String, callerId: String, path: String, body: [String: Any]) {
        guard let bearer = accessToken else {
            queuePendingAction(action: action, callId: callId, callerId: callerId)
            NativeCallPlugin.deliverAction(["action": action, "callId": callId, "callerId": callerId])
            return
        }
        postRpc(path: path, body: body, bearer: bearer) { ok in
            guard !ok else { return }
            queuePendingAction(action: action, callId: callId, callerId: callerId)
            NativeCallPlugin.deliverAction(["action": action, "callId": callId, "callerId": callerId])
        }
    }

    static func declineCall(callId: String, callerId: String = "") {
        guard !callId.isEmpty else { return }
        finishOrQueue(
            action: "decline",
            callId: callId,
            callerId: callerId,
            path: "aani_decline_call_session",
            body: ["p_call_id": callId]
        )
    }

    static func endCall(callId: String, reason: String, callerId: String = "") {
        guard !callId.isEmpty else { return }
        finishOrQueue(
            action: "end",
            callId: callId,
            callerId: callerId,
            path: "aani_end_call_session",
            body: ["p_call_id": callId, "p_reason": reason.isEmpty ? "ended" : reason]
        )
    }
}
