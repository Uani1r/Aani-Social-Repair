import Foundation
import CallKit
import PushKit
import AVFoundation
import UIKit

/**
 * استقبال مكالمات iOS الأصلية والتطبيق مغلق/في الخلفية:
 *
 *   * PushKit VoIP (PKPushRegistry): رمز VoIP يُسجَّل في device_tokens
 *     (provider = pushkit) من React عبر NativeCall، والإشعارات تصل عبر
 *     موضوع <bundle>.voip من عامل push-outbox.
 *   * CallKit: كل VoIP Push يُبلَّغ عنه فوراً (شرط iOS 13+) بمعرّف call_id
 *     الثابت فلا تتكرر واجهة النظام لمكالمة واحدة.
 *   * قبول/رفض/إنهاء CallKit يُبلَّغ إلى React بـcall_id، ويُحدَّث سجل
 *     call_sessions على الخادم مباشرةً لرفض/الإنهاء ولو كان التطبيق مغلقاً.
 *   * AVAudioSession يُهيَّأ لمكالمة صوتية عند القبول؛ إدارة السبيكر تبقى
 *     في CallAudioPlugin (نفس الجلسة).
 */
final class NativeCallManager: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
    static let shared = NativeCallManager()

    private struct ActiveCall {
        let callId: String
        let callerId: String
        let callerName: String
        let mode: String
        let uuid: UUID
    }

    private let provider: CXProvider
    private var registry: PKPushRegistry?
    private var callsByCallId: [String: ActiveCall] = [:]
    private var callsByUuid: [UUID: ActiveCall] = [:]
    private var answered: Set<UUID> = []
    private var expiryTimers: [UUID: DispatchWorkItem] = [:]
    private var pendingAnswerActions: [String: CXAnswerCallAction] = [:]
    private var pendingAnswerTimers: [String: DispatchWorkItem] = [:]

    private override init() {
        let configuration = CXProviderConfiguration(localizedName: "آني")
        configuration.supportsVideo = true
        configuration.maximumCallGroups = 1
        configuration.maximumCallsPerCallGroup = 1
        configuration.supportedHandleTypes = [.generic]
        configuration.includesCallsInRecents = false
        provider = CXProvider(configuration: configuration)
        super.init()
        provider.setDelegate(self, queue: nil)
    }

    func start() {
        guard registry == nil else { return }
        let pushRegistry = PKPushRegistry(queue: DispatchQueue.main)
        pushRegistry.delegate = self
        pushRegistry.desiredPushTypes = [.voIP]
        registry = pushRegistry
    }

    func isCallActive() -> Bool {
        return !callsByUuid.isEmpty
    }

    // MARK: - PushKit

    func pushRegistry(_ registry: PKPushRegistry, didUpdate credentials: PKPushCredentials, for type: PKPushType) {
        let token = credentials.token.map { String(format: "%02x", $0) }.joined()
        if !token.isEmpty {
            NativeCallPlugin.setVoipToken(token)
        }
    }

    func pushRegistry(_ registry: PKPushRegistry, didInvalidatePushTokenFor type: PKPushType) {
        UserDefaults.standard.removeObject(forKey: "aani_voip_token")
    }

    func pushRegistry(
        _ registry: PKPushRegistry,
        didReceiveIncomingPushWith payload: PKPushPayload,
        for type: PKPushType,
        completion: @escaping () -> Void
    ) {
        let data = payload.dictionaryPayload
        let callId = stringValue(data["call_id"])
        guard !callId.isEmpty else {
            completion()
            return
        }
        let callerId = stringValue(data["sender_id"]).isEmpty
            ? stringValue(data["caller_id"])
            : stringValue(data["sender_id"])
        let callerName = stringValue(data["actor_name"]).isEmpty
            ? stringValue(data["caller_name"])
            : stringValue(data["actor_name"])
        let mode = stringValue(data["mode"]) == "video" ? "video" : "audio"

        DispatchQueue.main.async {
            var completionCalled = false
            let completeOnce = {
                DispatchQueue.main.async {
                    guard !completionCalled else { return }
                    completionCalled = true
                    completion()
                }
            }
            // PushKit يفرض الإبلاغ عن كل Push؛ المكالمة نفسها تُحدَّث بلا تكرار UI.
            if let existing = self.callsByCallId[callId] {
                self.provider.reportCall(
                    with: existing.uuid,
                    updated: self.callUpdate(callId: callId, callerId: callerId, callerName: callerName, mode: mode)
                )
                completeOnce()
                return
            }
            let uuid = UUID()
            let call = ActiveCall(callId: callId, callerId: callerId, callerName: callerName, mode: mode, uuid: uuid)
            self.callsByCallId[callId] = call
            self.callsByUuid[uuid] = call
            let update = self.callUpdate(callId: callId, callerId: callerId, callerName: callerName, mode: mode)
            self.provider.reportNewIncomingCall(with: uuid, update: update) { [weak self] error in
                DispatchQueue.main.async {
                    guard let self = self else {
                        completeOnce()
                        return
                    }
                    if error != nil {
                        // فشل CallKit: تُنظَّف الحالة ولا يُرسل incomingCallPresented،
                        // فتعرض واجهة React المكالمة الواردة كبديل بدل إخفائها بلا واجهة نظام.
                        self.cleanup(uuid: uuid)
                        completeOnce()
                        return
                    }
                    // لا تُرسل الواجهة الأصلية إلا بعد نجاح reportNewIncomingCall.
                    NativeCallPlugin.deliverIncomingPresented(callId: callId)
                    self.scheduleExpiry(uuid: uuid)
                    completeOnce()
                }
            }
        }
    }

    private func callUpdate(callId: String, callerId: String, callerName: String, mode: String) -> CXCallUpdate {
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type: .generic, value: callerName.isEmpty ? callerId : callerName)
        update.localizedCallerName = callerName.isEmpty ? "مكالمة واردة" : callerName
        update.hasVideo = mode == "video"
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        return update
    }

    private func scheduleExpiry(uuid: UUID) {
        let timer = DispatchWorkItem { [weak self] in
            guard let self = self, let call = self.callsByUuid[uuid], !self.answered.contains(uuid) else { return }
            self.provider.reportCall(with: uuid, endedAt: Date(), reason: .unanswered)
            NativeSupabase.endCall(callId: call.callId, reason: "no-answer", callerId: call.callerId)
            self.cleanup(uuid: uuid)
        }
        expiryTimers[uuid] = timer
        DispatchQueue.main.asyncAfter(deadline: .now() + 45, execute: timer)
    }

    private func cleanup(uuid: UUID) {
        expiryTimers[uuid]?.cancel()
        expiryTimers.removeValue(forKey: uuid)
        answered.remove(uuid)
        if let call = callsByUuid.removeValue(forKey: uuid) {
            callsByCallId.removeValue(forKey: call.callId)
            pendingAnswerTimers[call.callId]?.cancel()
            pendingAnswerTimers.removeValue(forKey: call.callId)
            pendingAnswerActions.removeValue(forKey: call.callId)
        }
    }

    /** إنهاء واجهة CallKit عندما تنتهي المكالمة من التطبيق أو من الطرف الآخر. */
    func endCall(callId: String) {
        DispatchQueue.main.async {
            guard !callId.isEmpty, let call = self.callsByCallId[callId] else { return }
            self.provider.reportCall(with: call.uuid, endedAt: Date(), reason: .remoteEnded)
            self.cleanup(uuid: call.uuid)
        }
    }

    // MARK: - CXProviderDelegate

    func providerDidReset(_ provider: CXProvider) {
        expiryTimers.values.forEach { $0.cancel() }
        expiryTimers.removeAll()
        pendingAnswerTimers.values.forEach { $0.cancel() }
        pendingAnswerTimers.removeAll()
        pendingAnswerActions.values.forEach { $0.fail() }
        pendingAnswerActions.removeAll()
        callsByCallId.removeAll()
        callsByUuid.removeAll()
        answered.removeAll()
        deactivateAudio()
    }

    func provider(_ provider: CXProvider, perform action: CXAnswerCallAction) {
        guard let call = callsByUuid[action.callUUID] else {
            action.fail()
            return
        }
        // لا يُعلن CallKit القبول قبل أن يؤكد React قبول الجلسة على الخادم ونجاح
        // الاتصال. إن لم يصل التأكيد خلال المهلة يُفشل الإجراء وتنتهي الواجهة
        // والوسائط معاً بدل ترك مكالمة «مقبولة» بلا اتصال.
        pendingAnswerActions[call.callId] = action
        pendingAnswerTimers[call.callId]?.cancel()
        let timeout = DispatchWorkItem { [weak self] in
            guard let self = self, self.pendingAnswerActions[call.callId] != nil else { return }
            self.rejectAnswer(callId: call.callId, endReason: .failed)
        }
        pendingAnswerTimers[call.callId] = timeout
        DispatchQueue.main.asyncAfter(deadline: .now() + 12, execute: timeout)
        NativeCallPlugin.deliverAction([
            "action": "accept",
            "callId": call.callId,
            "callerId": call.callerId,
        ])
    }

    /** React يؤكد نجاح القبول على الخادم والاتصال (accepted=true) أو فشله. */
    func resolveAnswer(callId: String, accepted: Bool) {
        DispatchQueue.main.async {
            guard !callId.isEmpty, let action = self.pendingAnswerActions[callId],
                  let call = self.callsByCallId[callId] else { return }
            self.pendingAnswerTimers[callId]?.cancel()
            self.pendingAnswerTimers.removeValue(forKey: callId)
            self.pendingAnswerActions.removeValue(forKey: callId)
            if accepted {
                self.answered.insert(call.uuid)
                self.expiryTimers[call.uuid]?.cancel()
                self.expiryTimers.removeValue(forKey: call.uuid)
                self.activateAudio()
                action.fulfill()
            } else {
                action.fail()
                self.provider.reportCall(with: call.uuid, endedAt: Date(), reason: .failed)
                self.cleanup(uuid: call.uuid)
                if self.callsByUuid.isEmpty { self.deactivateAudio() }
            }
        }
    }

    private func rejectAnswer(callId: String, endReason: CXCallEndedReason) {
        guard let action = pendingAnswerActions[callId], let call = callsByCallId[callId] else { return }
        pendingAnswerTimers[callId]?.cancel()
        pendingAnswerTimers.removeValue(forKey: callId)
        pendingAnswerActions.removeValue(forKey: callId)
        action.fail()
        provider.reportCall(with: call.uuid, endedAt: Date(), reason: endReason)
        NativeSupabase.endCall(callId: callId, reason: "ended", callerId: call.callerId)
        cleanup(uuid: call.uuid)
        if callsByUuid.isEmpty { deactivateAudio() }
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        if let call = callsByUuid[action.callUUID] {
            if let pendingAnswer = pendingAnswerActions[call.callId] {
                pendingAnswerTimers[call.callId]?.cancel()
                pendingAnswerTimers.removeValue(forKey: call.callId)
                pendingAnswerActions.removeValue(forKey: call.callId)
                pendingAnswer.fail()
            }
            if answered.contains(action.callUUID) {
                NativeSupabase.endCall(callId: call.callId, reason: "ended", callerId: call.callerId)
            } else {
                NativeSupabase.declineCall(callId: call.callId, callerId: call.callerId)
            }
            cleanup(uuid: action.callUUID)
        }
        action.fulfill()
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        action.fulfill()
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        configureAudioSession(active: true)
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        // CallAudioPlugin وReact يحرران الجلسة عند انتهاء المكالمة؛ لا نعطّلها هنا
        // إن كانت هناك مكالمة أخرى نشطة.
        if callsByUuid.isEmpty {
            deactivateAudio()
        }
    }

    private func activateAudio() {
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth])
            try session.setActive(true)
        } catch {
            // فشل تهيئة الجلسة لا يُلغي قبول CallKit؛ WebRTC يحاول بدوره.
        }
    }

    private func configureAudioSession(active: Bool) {
        let session = AVAudioSession.sharedInstance()
        if active {
            try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetooth])
            try? session.setActive(true)
        }
    }

    private func deactivateAudio() {
        let session = AVAudioSession.sharedInstance()
        try? session.setActive(false, options: [.notifyOthersOnDeactivation])
    }

    private func stringValue(_ value: Any?) -> String {
        if let text = value as? String { return text.trimmingCharacters(in: .whitespacesAndNewlines) }
        if let number = value as? NSNumber { return number.stringValue }
        return ""
    }
}
