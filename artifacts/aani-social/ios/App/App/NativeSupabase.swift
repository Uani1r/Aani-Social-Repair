import Foundation
import CryptoKit

/**
 * نداءات Supabase من الكود الأصلي على iOS (بلا React ولا جلسة WebView):
 * تأكيد تسليم الرسالة من رمز الإشعار، ورفض/إنهاء المكالمة من CallKit.
 * المفتاح العام (publishable) فقط، والرمز الخام لا يُرسل أبداً بل SHA-256 hex.
 * رمز جلسة المستخدم يُمرَّر من الصفحة ويُحفظ محلياً لنداءات authenticated.
 */
enum NativeSupabase {
    private static let defaults = UserDefaults.standard
    private static let tokenKey = "aani_native_access_token"
    private static let urlKey = "aani_native_supabase_url"
    private static let keyKey = "aani_native_supabase_key"
    private static let queueKey = "aani_delivery_pending_hashes"
    private static let defaultUrl = "https://auqqqwfjxrxizlmeweka.supabase.co"
    private static let defaultPublicKey = "sb_publishable_RD_YttgesZJraGb7dvuArQ_ggxUCfmt"

    static func setAuthSession(accessToken: String?, supabaseUrl: String?, supabaseKey: String?) {
        if let token = accessToken, !token.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            defaults.set(token, forKey: tokenKey)
        } else if accessToken != nil {
            defaults.removeObject(forKey: tokenKey)
        }
        if let url = supabaseUrl, url.hasPrefix("https://") {
            defaults.set(url, forKey: urlKey)
        }
        if let key = supabaseKey, !key.isEmpty {
            defaults.set(key, forKey: keyKey)
        }
    }

    private static var baseUrl: String { defaults.string(forKey: urlKey) ?? defaultUrl }
    private static var publicKey: String { defaults.string(forKey: keyKey) ?? defaultPublicKey }
    private static var accessToken: String? {
        let value = defaults.string(forKey: tokenKey)
        return value?.isEmpty == false ? value : nil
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

    private static func readQueue() -> [String] {
        defaults.stringArray(forKey: queueKey) ?? []
    }

    private static func writeQueue(_ hashes: [String]) {
        defaults.set(hashes, forKey: queueKey)
    }

    private static func postDeliveryHash(_ hash: String, completion: @escaping (Bool) -> Void) {
        postRpc(path: "aani_confirm_message_delivery", body: ["p_token_hash": hash], bearer: nil, completion: completion)
    }

    /** تأكيد تسليم رسالة بعد عرض إشعارها (Notification Service Extension). */
    static func confirmDelivery(token: String, completion: @escaping (Bool) -> Void) {
        let trimmed = token.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            completion(false)
            return
        }
        let hash = sha256Hex(trimmed)
        var queue = readQueue()
        if !queue.contains(hash) { queue.append(hash) }
        writeQueue(queue)
        postDeliveryHash(hash) { ok in
            if ok {
                var latest = readQueue()
                latest.removeAll { $0 == hash }
                writeQueue(latest)
            }
            completion(ok)
        }
    }

    static func flushPendingDeliveries() {
        let queue = readQueue()
        guard !queue.isEmpty else { return }
        for hash in queue {
            postDeliveryHash(hash) { ok in
                if ok {
                    var latest = readQueue()
                    latest.removeAll { $0 == hash }
                    writeQueue(latest)
                }
            }
        }
    }

    static func declineCall(callId: String) {
        guard !callId.isEmpty, let bearer = accessToken else { return }
        postRpc(path: "aani_decline_call_session", body: ["p_call_id": callId], bearer: bearer)
    }

    static func endCall(callId: String, reason: String) {
        guard !callId.isEmpty, let bearer = accessToken else { return }
        postRpc(
            path: "aani_end_call_session",
            body: ["p_call_id": callId, "p_reason": reason.isEmpty ? "ended" : reason],
            bearer: bearer
        )
    }
}
