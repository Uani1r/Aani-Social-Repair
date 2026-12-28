import Foundation
import Security

/**
 * طبقة Keychain قابلة للاستبدال في الاختبارات: تحاكي أخطاء Security Framework
 * (فشل الحذف أو الإضافة) بلا جهاز ولا شهادات.
 */
protocol NativeKeychainBacking {
    func readData() -> Data?
    func deleteItem() -> OSStatus
    func addItem(_ data: Data) -> OSStatus
}

struct SystemNativeKeychain: NativeKeychainBacking {
    let service: String
    let account: String

    private var baseQuery: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }

    func readData() -> Data? {
        var query = baseQuery
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess else { return nil }
        return item as? Data
    }

    func deleteItem() -> OSStatus {
        SecItemDelete(baseQuery as CFDictionary)
    }

    func addItem(_ data: Data) -> OSStatus {
        var query = baseQuery
        query[kSecValueData as String] = data
        query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        return SecItemAdd(query as CFDictionary, nil)
    }
}

/**
 * حالة جلسة المصادقة الأصلية على iOS: الرمز في Keychain، ومؤشر الجلسة
 * والإجراءات المعلّقة في UserDefaults. لا يُستخدم رمز Keychain إلا إذا كان
 * مؤشر الجلسة موجوداً، ففشل حذف Keychain لا يسمح باستخدام رمز حساب سابق.
 */
final class NativeAuthSessionStore {
    static let urlKey = "aani_native_supabase_url"
    static let keyKey = "aani_native_supabase_key"
    static let queueKey = "aani_delivery_pending_hashes"
    static let pendingActionKey = "aani_native_pending_call_action"
    static let subjectKey = "aani_native_access_token_sub"
    static let activeKey = "aani_native_session_active"
    static let defaultUrl = "https://auqqqwfjxrxizlmeweka.supabase.co"
    static let defaultPublicKey = "sb_publishable_RD_YttgesZJraGb7dvuArQ_ggxUCfmt"

    let keychain: NativeKeychainBacking
    let defaults: UserDefaults
    var onClearPendingAction: () -> Void

    init(
        keychain: NativeKeychainBacking,
        defaults: UserDefaults = .standard,
        onClearPendingAction: @escaping () -> Void = {}
    ) {
        self.keychain = keychain
        self.defaults = defaults
        self.onClearPendingAction = onClearPendingAction
    }

    /**
     * جزء JWT بترميز Base64URL بلا حشو: يجب ألا يكون فارغاً، ولا يحوي محارف
     * خارج أبجدية Base64URL، وأن يفك إلى كائن JSON صالح.
     */
    private static func decodeJWTSegment(_ segment: Substring) -> [String: Any]? {
        guard !segment.isEmpty else { return nil }
        let allowed = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")
        guard segment.unicodeScalars.allSatisfy({ allowed.contains($0) }),
              segment.count % 4 != 1 else { return nil }
        var base64 = String(segment)
            .replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        while base64.count % 4 != 0 { base64 += "=" }
        guard let data = Data(base64Encoded: base64),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return json
    }

    /**
     * لا يُقبل إلا JWT بثلاثة أجزاء بالضبط (Header.Payload.Signature)، بلا جزء
     * فارغ، مع Header وPayload صالحين، وsub نصي غير فارغ.
     */
    static func tokenSubject(_ token: String) -> String {
        let parts = token.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3 else { return "" }
        guard !parts[2].isEmpty,
              decodeJWTSegment(parts[0]) != nil,
              let json = decodeJWTSegment(parts[1]),
              let sub = json["sub"] as? String else { return "" }
        return sub.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var baseUrl: String { defaults.string(forKey: Self.urlKey) ?? Self.defaultUrl }
    var publicKey: String { defaults.string(forKey: Self.keyKey) ?? Self.defaultPublicKey }

    private func rawToken() -> String? {
        guard let data = keychain.readData(),
              let token = String(data: data, encoding: .utf8),
              !token.isEmpty else { return nil }
        return token
    }

    /** الرمز الحالي لا يُعتبر جلسة إلا إذا نجح حفظه ووُضع مؤشر الجلسة وطابق sub مخزوناً. */
    var accessToken: String? {
        guard defaults.bool(forKey: Self.activeKey),
              let token = rawToken() else { return nil }
        let subject = Self.tokenSubject(token)
        guard !subject.isEmpty,
              let expected = defaults.string(forKey: Self.subjectKey),
              !expected.isEmpty,
              subject == expected else { return nil }
        return token
    }

    @discardableResult
    private func deleteToken() -> Bool {
        let status = keychain.deleteItem()
        let deleted = status == errSecSuccess || status == errSecItemNotFound
        if !deleted {
            // حتى لو بقيت النسخة القديمة في Keychain فلا تعود جلسة صالحة.
            defaults.removeObject(forKey: Self.activeKey)
        }
        return deleted
    }

    private func writeToken(_ token: String) -> Bool {
        let data = Data(token.utf8)
        // امسح القديم أولاً وتأكد من نجاح الحذف؛ إن فشل فلا نضيف ولا نُبقي الجلسة.
        guard deleteToken() else {
            defaults.removeObject(forKey: Self.activeKey)
            return false
        }
        let addStatus = keychain.addItem(data)
        guard addStatus == errSecSuccess else {
            // فشل الإضافة: التنظيف أفضل جهد، والحالة تبقى بلا جلسة صالحة.
            let cleanupStatus = keychain.deleteItem()
            if cleanupStatus != errSecSuccess && cleanupStatus != errSecItemNotFound {
                defaults.removeObject(forKey: Self.activeKey)
            }
            defaults.removeObject(forKey: Self.activeKey)
            return false
        }
        return true
    }

    private func clearPendingActions() {
        defaults.removeObject(forKey: Self.pendingActionKey)
        defaults.removeObject(forKey: Self.queueKey)
        onClearPendingAction()
    }

    /** مسح ما يخص جلسة المستخدم فقط (ليس عنوان Supabase ولا مفتاحه العام). */
    func clearSession() {
        deleteToken()
        defaults.removeObject(forKey: Self.activeKey)
        defaults.removeObject(forKey: Self.subjectKey)
        clearPendingActions()
    }

    func setAuthSession(accessToken: String?, supabaseUrl: String?, supabaseKey: String?) {
        // غياب الرمز (nil من JavaScript) والنص الفارغ كلاهما تسجيل خروج صريح.
        let trimmed = (accessToken ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty {
            clearSession()
        } else {
            let subject = Self.tokenSubject(trimmed)
            let previous = defaults.string(forKey: Self.subjectKey) ?? ""
            let hadSession = rawToken() != nil || !previous.isEmpty || defaults.bool(forKey: Self.activeKey)
            if hadSession && subject != previous {
                // حساب آخر: لا تنفّذ إجراء أو تأكيداً عائداً إلى الحساب السابق.
                clearPendingActions()
            }
            if writeToken(trimmed) {
                defaults.set(true, forKey: Self.activeKey)
                if subject.isEmpty {
                    defaults.removeObject(forKey: Self.subjectKey)
                } else {
                    defaults.set(subject, forKey: Self.subjectKey)
                }
            } else {
                // فشل حفظ الرمز: لا يبقى رمز/معرّف قديم يُعتبر جلسة صالحة.
                defaults.removeObject(forKey: Self.activeKey)
                defaults.removeObject(forKey: Self.subjectKey)
            }
        }
        if let url = supabaseUrl, url.hasPrefix("https://") {
            defaults.set(url, forKey: Self.urlKey)
        }
        if let key = supabaseKey, !key.isEmpty {
            defaults.set(key, forKey: Self.keyKey)
        }
    }

    func queuePendingAction(action: String, callId: String, callerId: String) {
        let pending: [String: Any] = ["action": action, "callId": callId, "callerId": callerId]
        if let data = try? JSONSerialization.data(withJSONObject: pending) {
            defaults.set(data, forKey: Self.pendingActionKey)
        }
    }

    func consumePersistedAction() -> [String: Any]? {
        guard let data = defaults.data(forKey: Self.pendingActionKey) else { return nil }
        defaults.removeObject(forKey: Self.pendingActionKey)
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    func readQueue() -> [String] {
        defaults.stringArray(forKey: Self.queueKey) ?? []
    }

    func writeQueue(_ hashes: [String]) {
        defaults.set(hashes, forKey: Self.queueKey)
    }
}
