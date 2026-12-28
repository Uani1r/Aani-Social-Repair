import Foundation
import Security
import XCTest
@testable import AaniNativeAuth

final class FakeNativeKeychain: NativeKeychainBacking {
    var stored: Data?
    var deleteStatuses: [OSStatus] = []
    var addStatuses: [OSStatus] = []
    var deleteCalls = 0
    var addCalls = 0

    func readData() -> Data? {
        stored
    }

    func deleteItem() -> OSStatus {
        deleteCalls += 1
        let status = deleteStatuses.isEmpty ? errSecSuccess : deleteStatuses.removeFirst()
        if status == errSecSuccess || status == errSecItemNotFound {
            stored = nil
        }
        return status
    }

    func addItem(_ data: Data) -> OSStatus {
        addCalls += 1
        let status = addStatuses.isEmpty ? errSecSuccess : addStatuses.removeFirst()
        if status == errSecSuccess {
            stored = data
        }
        return status
    }
}

private let deleteFailure: OSStatus = -34018
private let addFailure: OSStatus = -25299

private func makeToken(sub: String) -> String {
    let header = "eyJhbGciOiJIUzI1NiJ9"
    let payload = Data("{\"sub\":\"\(sub)\"}".utf8).base64EncodedString()
        .replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
    return "\(header).\(payload).signature-\(sub)"
}

private func base64URL(_ text: String) -> String {
    Data(text.utf8).base64EncodedString()
        .replacingOccurrences(of: "+", with: "-")
        .replacingOccurrences(of: "/", with: "_")
        .replacingOccurrences(of: "=", with: "")
}

private func makeToken(payloadJSON: String) -> String {
    makeToken(headerJSON: "{\"alg\":\"HS256\",\"typ\":\"JWT\"}", payloadJSON: payloadJSON)
}

private func makeToken(
    headerJSON: String,
    payloadJSON: String,
    signature: String = "signature"
) -> String {
    "\(base64URL(headerJSON)).\(base64URL(payloadJSON)).\(signature)"
}

final class NativeAuthSessionTests: XCTestCase {
    private var defaults: UserDefaults!
    private var keychain: FakeNativeKeychain!
    private var store: NativeAuthSessionStore!
    private var clearedMemoryActions = 0
    private let suiteName = "AaniNativeAuthSessionTests"

    override func setUp() {
        super.setUp()
        defaults = UserDefaults(suiteName: suiteName)!
        defaults.removePersistentDomain(forName: suiteName)
        keychain = FakeNativeKeychain()
        clearedMemoryActions = 0
        store = NativeAuthSessionStore(
            keychain: keychain,
            defaults: defaults,
            onClearPendingAction: { [weak self] in self?.clearedMemoryActions += 1 }
        )
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suiteName)
        defaults = nil
        keychain = nil
        store = nil
        super.tearDown()
    }

    private func login(_ sub: String) -> String {
        let token = makeToken(sub: sub)
        store.setAuthSession(
            accessToken: token,
            supabaseUrl: "https://example.supabase.co",
            supabaseKey: "public-key"
        )
        return token
    }

    private func queuePending(_ callId: String) {
        store.queuePendingAction(action: "decline", callId: callId, callerId: "caller")
        store.writeQueue(["hash-\(callId)"])
    }

    private func forceStoredToken(
        _ token: String,
        active: Bool = true,
        subject: String? = nil
    ) {
        keychain.stored = Data(token.utf8)
        defaults.set(active, forKey: NativeAuthSessionStore.activeKey)
        if let subject = subject {
            defaults.set(subject, forKey: NativeAuthSessionStore.subjectKey)
        } else {
            defaults.removeObject(forKey: NativeAuthSessionStore.subjectKey)
        }
    }

    func testLogoutSuccessDeletesTokenAndClearsSessionState() {
        let token = login("user-a")
        XCTAssertEqual(store.accessToken, token)

        store.setAuthSession(accessToken: nil, supabaseUrl: nil, supabaseKey: nil)

        XCTAssertNil(store.accessToken)
        XCTAssertNil(keychain.stored)
        XCTAssertNil(defaults.string(forKey: NativeAuthSessionStore.subjectKey))
        XCTAssertNil(defaults.data(forKey: NativeAuthSessionStore.pendingActionKey))
        XCTAssertNil(defaults.stringArray(forKey: NativeAuthSessionStore.queueKey))
        XCTAssertEqual(clearedMemoryActions, 1)
    }

    func testEmptyAndWhitespaceTokenLogsOutExplicitly() {
        let token = login("user-a")
        XCTAssertEqual(store.accessToken, token)

        store.setAuthSession(accessToken: "   \n", supabaseUrl: nil, supabaseKey: nil)

        XCTAssertNil(store.accessToken)
        XCTAssertNil(keychain.stored)
        XCTAssertNil(defaults.string(forKey: NativeAuthSessionStore.subjectKey))
    }

    func testLogoutPreservesPublicSupabaseUrlAndKey() {
        _ = login("user-a")
        store.setAuthSession(
            accessToken: nil,
            supabaseUrl: nil,
            supabaseKey: nil
        )

        XCTAssertEqual(store.baseUrl, "https://example.supabase.co")
        XCTAssertEqual(store.publicKey, "public-key")
    }

    func testDeleteFailureDuringLogoutCannotReuseOldKeychainToken() {
        let oldToken = login("user-a")
        queuePending("old-call")
        // الحذف يفشل تاركاً الرمز القديم فعلياً داخل Keychain.
        keychain.deleteStatuses = [deleteFailure]

        store.setAuthSession(accessToken: nil, supabaseUrl: nil, supabaseKey: nil)

        XCTAssertNotNil(keychain.stored, "المحاكاة يجب أن تبقي الرمز القديم بعد فشل الحذف")
        XCTAssertEqual(String(data: keychain.stored!, encoding: .utf8), oldToken)
        XCTAssertNil(store.accessToken, "فشل الحذف يجب ألا يسمح باستخدام الرمز القديم")
        XCTAssertNil(defaults.string(forKey: NativeAuthSessionStore.subjectKey))
        XCTAssertNil(defaults.data(forKey: NativeAuthSessionStore.pendingActionKey))
        XCTAssertNil(defaults.stringArray(forKey: NativeAuthSessionStore.queueKey))
        XCTAssertEqual(clearedMemoryActions, 1)
    }

    func testDeleteFailureDuringAccountSwitchNeverKeepsAccountATokenUsable() {
        let tokenA = login("user-a")
        queuePending("call-a")
        let addsBeforeSwitch = keychain.addCalls
        keychain.deleteStatuses = [deleteFailure]

        store.setAuthSession(
            accessToken: makeToken(sub: "user-b"),
            supabaseUrl: nil,
            supabaseKey: nil
        )

        XCTAssertEqual(keychain.stored.flatMap { String(data: $0, encoding: .utf8) }, tokenA)
        XCTAssertNil(store.accessToken, "رمز A المتبقي بعد فشل الحذف لا يُستخدم لحساب B")
        XCTAssertNil(defaults.string(forKey: NativeAuthSessionStore.subjectKey))
        XCTAssertNil(store.consumePersistedAction())
        XCTAssertNil(defaults.stringArray(forKey: NativeAuthSessionStore.queueKey))
        XCTAssertEqual(clearedMemoryActions, 1)
        XCTAssertEqual(keychain.addCalls, addsBeforeSwitch, "لا نضيف رمزاً جديداً قبل نجاح حذف القديم")
    }

    func testAddFailureAfterLogoutLeavesNoUsableOldToken() {
        _ = login("user-a")
        keychain.addStatuses = [addFailure]

        store.setAuthSession(
            accessToken: makeToken(sub: "user-b"),
            supabaseUrl: nil,
            supabaseKey: nil
        )

        XCTAssertNil(store.accessToken)
        XCTAssertNil(keychain.stored)
        XCTAssertNil(defaults.string(forKey: NativeAuthSessionStore.subjectKey))
    }

    func testAddFailureOnFirstLoginLeavesNoSession() {
        keychain.addStatuses = [addFailure]

        _ = login("user-a")

        XCTAssertNil(store.accessToken)
        XCTAssertNil(keychain.stored)
        XCTAssertNil(defaults.string(forKey: NativeAuthSessionStore.subjectKey))
    }

    func testAccountSwitchClearsPreviousAccountActionAndUsesOnlyNewToken() {
        let tokenA = login("user-a")
        queuePending("call-a")
        XCTAssertNotNil(store.consumePersistedAction())

        // أعد الإجراء المعلّق ليُختبر مسحه عند التبديل المباشر A→B.
        queuePending("call-a-again")
        let tokenB = login("user-b")

        XCTAssertEqual(store.accessToken, tokenB)
        XCTAssertNotEqual(store.accessToken, tokenA)
        XCTAssertEqual(defaults.string(forKey: NativeAuthSessionStore.subjectKey), "user-b")
        XCTAssertNil(store.consumePersistedAction())
        XCTAssertNil(defaults.stringArray(forKey: NativeAuthSessionStore.queueKey))
        XCTAssertEqual(clearedMemoryActions, 1)
    }

    func testSameAccountRefreshKeepsPendingAction() {
        _ = login("user-a")
        queuePending("call-a")
        let refreshed = login("user-a")

        XCTAssertEqual(store.accessToken, refreshed)
        XCTAssertNotNil(store.consumePersistedAction())
        XCTAssertEqual(defaults.stringArray(forKey: NativeAuthSessionStore.queueKey), ["hash-call-a"])
        XCTAssertEqual(clearedMemoryActions, 0)
    }

    func testAccountSwitchDoesNotClearPublicSupabaseSettings() {
        _ = login("user-a")
        _ = login("user-b")

        XCTAssertEqual(store.baseUrl, "https://example.supabase.co")
        XCTAssertEqual(store.publicKey, "public-key")
        XCTAssertNotNil(defaults.string(forKey: NativeAuthSessionStore.urlKey))
        XCTAssertNotNil(defaults.string(forKey: NativeAuthSessionStore.keyKey))
    }

    func testTokenWithoutSubReturnsNilEvenWithActiveMarker() {
        let token = makeToken(payloadJSON: "{\"role\":\"authenticated\"}")
        forceStoredToken(token, active: true, subject: "user-a")

        XCTAssertNil(store.accessToken)
    }

    func testTokenWithInvalidPayloadReturnsNil() {
        let invalidJSON = makeToken(payloadJSON: "not-json")
        forceStoredToken(invalidJSON, active: true, subject: "user-a")
        XCTAssertNil(store.accessToken)

        let malformedJWT = "not-a-jwt"
        forceStoredToken(malformedJWT, active: true, subject: "user-a")
        XCTAssertNil(store.accessToken)
    }

    func testMissingSubjectKeyReturnsNilWithStoredTokenAndActiveMarker() {
        let oldToken = login("user-a")
        XCTAssertEqual(store.accessToken, oldToken)
        defaults.removeObject(forKey: NativeAuthSessionStore.subjectKey)
        XCTAssertEqual(defaults.bool(forKey: NativeAuthSessionStore.activeKey), true)
        XCTAssertEqual(keychain.stored.flatMap { String(data: $0, encoding: .utf8) }, oldToken)

        XCTAssertNil(store.accessToken)
    }

    func testSubjectMismatchDoesNotReturnPreviousAccountToken() {
        let tokenA = login("user-a")
        defaults.set("user-b", forKey: NativeAuthSessionStore.subjectKey)

        XCTAssertNotEqual(store.accessToken, tokenA)
        XCTAssertNil(store.accessToken)
    }

    func testTokenWithoutSubDoesNotReturnPreviousAccountToken() {
        let tokenA = login("user-a")
        let tokenWithoutSub = makeToken(payloadJSON: "{\"session_id\":\"s\"}")
        forceStoredToken(tokenWithoutSub, active: true, subject: "user-a")

        XCTAssertNotEqual(store.accessToken, tokenA)
        XCTAssertNil(store.accessToken)
    }

    func testTwoPartJWTWithValidSubIsRejected() {
        let validParts = makeToken(sub: "user-a").split(separator: ".", omittingEmptySubsequences: false)
        let twoParts = "\(validParts[0]).\(validParts[1])"

        XCTAssertEqual(NativeAuthSessionStore.tokenSubject(twoParts), "")
        forceStoredToken(twoParts, active: true, subject: "user-a")
        XCTAssertNil(store.accessToken)
    }

    func testFourPartJWTWithValidSubIsRejected() {
        let fourParts = "\(makeToken(sub: "user-a")).extra"

        XCTAssertEqual(NativeAuthSessionStore.tokenSubject(fourParts), "")
        forceStoredToken(fourParts, active: true, subject: "user-a")
        XCTAssertNil(store.accessToken)
    }

    func testEmptyJWTSegmentsAreRejected() {
        let parts = makeToken(sub: "user-a")
            .split(separator: ".", omittingEmptySubsequences: false)
            .map(String.init)
        let tokens = [
            ".\(parts[1]).\(parts[2])",
            "\(parts[0])..\(parts[2])",
            "\(parts[0]).\(parts[1]).",
        ]

        for token in tokens {
            XCTAssertEqual(NativeAuthSessionStore.tokenSubject(token), "", token)
            forceStoredToken(token, active: true, subject: "user-a")
            XCTAssertNil(store.accessToken, token)
        }
    }

    func testInvalidHeaderIsRejected() {
        let invalidJSONHeader = makeToken(
            headerJSON: "not-json",
            payloadJSON: "{\"sub\":\"user-a\"}"
        )
        let invalidBase64Header = "@@@@.\(base64URL("{\"sub\":\"user-a\"}")).signature"

        for token in [invalidJSONHeader, invalidBase64Header] {
            XCTAssertEqual(NativeAuthSessionStore.tokenSubject(token), "", token)
            forceStoredToken(token, active: true, subject: "user-a")
            XCTAssertNil(store.accessToken, token)
        }
    }

    func testInvalidPayloadSegmentIsRejected() {
        let invalidJSONPayload = makeToken(
            headerJSON: "{\"alg\":\"HS256\"}",
            payloadJSON: "not-json"
        )
        let nonObjectPayload = makeToken(
            headerJSON: "{\"alg\":\"HS256\"}",
            payloadJSON: "[1,2]"
        )
        let invalidBase64Payload = "\(base64URL("{\"alg\":\"HS256\"}")).@@@.signature"

        for token in [invalidJSONPayload, nonObjectPayload, invalidBase64Payload] {
            XCTAssertEqual(NativeAuthSessionStore.tokenSubject(token), "", token)
            forceStoredToken(token, active: true, subject: "user-a")
            XCTAssertNil(store.accessToken, token)
        }
    }

    func testValidThreePartJWTWithMatchingSubIsAccepted() {
        let token = makeToken(
            headerJSON: "{\"alg\":\"HS256\",\"typ\":\"JWT\"}",
            payloadJSON: "{\"sub\":\"user-a\",\"role\":\"authenticated\"}"
        )

        XCTAssertEqual(NativeAuthSessionStore.tokenSubject(token), "user-a")
        forceStoredToken(token, active: true, subject: "user-a")
        XCTAssertEqual(store.accessToken, token)
    }

    func testValidLoginAndRefreshStillReturnMatchingToken() {
        let tokenA = login("user-a")
        XCTAssertEqual(store.accessToken, tokenA)
        XCTAssertEqual(defaults.string(forKey: NativeAuthSessionStore.subjectKey), "user-a")

        let refreshed = makeToken(sub: "user-a")
        store.setAuthSession(
            accessToken: refreshed,
            supabaseUrl: nil,
            supabaseKey: nil
        )

        XCTAssertEqual(store.accessToken, refreshed)
        XCTAssertEqual(defaults.string(forKey: NativeAuthSessionStore.subjectKey), "user-a")
    }
}
