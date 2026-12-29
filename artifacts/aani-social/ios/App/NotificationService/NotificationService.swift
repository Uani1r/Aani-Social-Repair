import UserNotifications
import CryptoKit
import Foundation

/**
 * Notification Service Extension لتأكيد استلام الإشعار على iOS والتطبيق مغلق:
 * تعمل عند وصول إشعار يحمل mutable-content = 1 (يرسله push-outbox في aps).
 * إذا كان الإشعار رسالة تحمل data.delivery_token فتحسب SHA-256 hex وترسلها
 * إلى aani_confirm_message_delivery بالمفتاح العام (بلا جلسة ولا سر خادم)، ثم
 * تسلّم الإشعار.
 *
 * حد الدلالة: delivered_at هنا يعني «وصل الإشعار إلى امتداد الخدمة وأُرسل
 * تأكيده»، وليس إثبات عرض مرئي على الشاشة ولا قراءة المستخدم (read_at يبقى
 * مستقلاً). فشل الاتصال بـSupabase لا يمنع تسليم الإشعار الأصلي، وcontentHandler
 * يُستدعى مرة واحدة دائماً سواء نجح الاتصال أو انتهت المهلة.
 *
 * المهلة محدودة (النظام يقصّ الامتداد بعد ~30 ثانية): 12 ثانية داخلية وطلب
 * URLSession بمهلة 10 ثوانٍ.
 */
class NotificationService: UNNotificationServiceExtension {
    private static let defaultUrl = "https://auqqqwfjxrxizlmeweka.supabase.co"
    private static let defaultPublicKey = "sb_publishable_RD_YttgesZJraGb7dvuArQ_ggxUCfmt"

    private var contentHandler: ((UNNotificationContent) -> Void)?
    private var bestAttemptContent: UNMutableNotificationContent?
    private var finished = false

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        self.contentHandler = contentHandler
        self.bestAttemptContent = request.content.mutableCopy() as? UNMutableNotificationContent
        let userInfo = request.content.userInfo
        var data: [String: Any] = [:]
        if let nested = userInfo["data"] as? [String: Any] {
            data = nested
        } else {
            for (key, value) in userInfo {
                if let name = key as? String {
                    data[name] = value
                }
            }
        }
        let type = data["type"] as? String ?? ""
        let token = data["delivery_token"] as? String ?? ""
        let messageId = data["message_id"] as? String ?? ""
        guard type == "message", !token.isEmpty, !messageId.isEmpty else {
            finish()
            return
        }
        // لا ينتظر الامتداد أكثر من ~12 ثانية حتى لا يقصّه النظام.
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self] in
            self?.finish()
        }
        confirmDelivery(token: token)
    }

    override func serviceExtensionTimeWillExpire() {
        finish()
    }

    private func confirmDelivery(token: String) {
        let hash = SHA256.hash(data: Data(token.utf8)).map { String(format: "%02x", $0) }.joined()
        let urlString = (UserDefaults.standard.string(forKey: "aani_native_supabase_url")
            ?? NotificationService.defaultUrl) + "/rest/v1/rpc/aani_confirm_message_delivery"
        let publicKey = UserDefaults.standard.string(forKey: "aani_native_supabase_key")
            ?? NotificationService.defaultPublicKey
        guard let url = URL(string: urlString),
              let body = try? JSONSerialization.data(withJSONObject: ["p_token_hash": hash]) else {
            finish()
            return
        }
        var request = URLRequest(url: url, timeoutInterval: 10)
        request.httpMethod = "POST"
        request.httpBody = body
        request.setValue(publicKey, forHTTPHeaderField: "apikey")
        request.setValue("Bearer " + publicKey, forHTTPHeaderField: "authorization")
        request.setValue("application/json", forHTTPHeaderField: "content-type")
        request.setValue("application/json", forHTTPHeaderField: "accept")
        URLSession.shared.dataTask(with: request) { [weak self] _, _, _ in
            self?.finish()
        }.resume()
    }

    private func finish() {
        DispatchQueue.main.async {
            guard !self.finished else { return }
            self.finished = true
            let content = self.bestAttemptContent ?? UNMutableNotificationContent()
            self.contentHandler?(content)
            self.contentHandler = nil
        }
    }
}
