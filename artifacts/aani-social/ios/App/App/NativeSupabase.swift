import Foundation
import CryptoKit
import Security

/**
 * نداءات Supabase من الكود الأصلي على iOS (بلا React ولا جلسة WebView):
 * تأكيد تسليم الرسالة من رمز الإشعار، ورفض/إنهاء المكالمة من CallKit.
 * المفتاح العام (publishable) فقط، والرمز الخام لا يُرسل أبداً بل SHA-256 hex.
 *
 * رمز جلسة المستخدم يُحفظ في Keychain (خدمة مستقلة عن UserDefaults) ولا يُخزن
 * أي سر خادم في التطبيق. عند غياب الرمز أو انتهاء صلاحيته (401) يُحفظ إجراء
 * النظام مع call_id ليتمّه React بعد استعادة الجلسة بدل ادعاء نجاح وهمي.
 */
enum NativeSupabase {
    private static let defaults = UserDefaults.standard
    private static let urlKey = "aani_native_supabase_url"
    private static let keyKey = "aani_native_supabase_key"
    private static let queueKey = "aani_delivery_pending_hashes"
    private static let pendingActionKey = "aani_native_pending_call_action"
    private static let subjectKey = "aani_native_access_token_sub"
    private static let tokenService = "com.aani.social.nativecall"
    private static let tokenAccount = "access_token"
    private static let defaultUrl = "https://auqqqwfjxrxizlmeweka.supabase.co"
    private static let defaultPublicKey = "sb_publishable_RD_YttgesZJraGb7dvuArQ_ggxUCfmt"

    private static func keychainQuery() -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: tokenService,
            kSecAttrAccount as String: tokenAccount,
        ]
    }

    private static func tokenSubject(_ token: String) -> String {
        let parts = token.split(separator: ".")
        guard parts.count >= 2 else { return "" }
        var base64 = String(parts[1])
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        while base64.count % 4 != 0 { base64 += "=" }
        guard let data = Data(base64Encoded: base64),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let sub = json["sub"] as? String else { return "" }
        return sub.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func writeToken(_ token: String) -> Bool {
        let data = Data(token.utf8)
        // امسح القديم أولاً: إن فشلت الإضافة فلا يبقى رمز سابق صالحاً بالخطأ.
        var query = keychainQuery()
        SecItemDelete(query as CFDictionary)
        query[kSecValueData as String] = data
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(query as CFDictionary, nil) == errSecSuccess
    }

    private static func readToken() -> String? {
        var query = keychainQuery()
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
              let data = item as? Data,
              let token = String(data: data, encoding: .utf8),
              !token.isEmpty else { return nil }
        return token
    }

    private static func deleteToken() {
        SecItemDelete(keychainQuery() as CFDictionary)
    }

    /** مسح ما يخص جلسة المستخدم فقط (ليس عنوان Supabase ولا مفتاحه العام). */
    private static func clearSession() {
        deleteToken()
        defaults.removeObject(forKey: subjectKey)
        defaults.removeObject(forKey: pendingActionKey)
        defaults.removeObject(forKey: queueKey)
        NativeCallPlugin.clearPendingAction()
    }

    static func setAuthSession(accessToken: String?, supabaseUrl: String?, supabaseKey: String?) {
        // غياب الرمز (nil من JavaScript) والنص الفارغ كلاهما تسجيل خروج صريح:
        // يجب ألا يبقى رمز الحساب السابق أو إجراءاته معلّقاً.
        let trimmed = (accessToken ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            clearSession()
        } else {
            let subject = tokenSubject(trimmed)
            let previous = defaults.string(forKey: subjectKey) ?? ""
            let hadSession = readToken() != nil || !previous.isEmpty
            if hadSession && subject != previous {
                // حساب آخر: لا تنفّذ إجراء أو تأكيداً عائداً إلى الحساب السابق.
                defaults.removeObject(forKey: pendingActionKey)
                defaults.removeObject(forKey: queueKey)
                NativeCallPlugin.clearPendingAction()
            }
            if writeToken(trimmed) {
                if subject.isEmpty {
                    defaults.removeObject(forKey: subjectKey)
                } else {
                    defaults.set(subject, forKey: subjectKey)
                }
            } else {
                // فشل حفظ الرمز: لا يبقى رمز/معرّف قديم يُعتبر جلسة صالحة.
                deleteToken()
                defaults.removeObject(forKey: subjectKey)
            }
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
    private static var accessToken: String? { readToken() }

    static func queuePendingAction(action: String, callId: String, callerId: String) {
        let pending: [String: Any] = ["action": action, "callId": callId, "callerId": callerId]
        if let data = try? JSONSerialization.data(withJSONObject: pending) {
            defaults.set(data, forKey: pendingActionKey)
        }
    }

    static func consumePersistedAction() -> [String: Any]? {
        guard let data = defaults.data(forKey: pendingActionKey) else { return nil }
        defaults.removeObject(forKey: pendingActionKey)
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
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

    /** تأكيد وصول الإشعار إلى امتداد الخدمة (لا إثبات عرض مرئي ولا قراءة). */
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

