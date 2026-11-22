import XCTest
@testable import Margin

/// M42.31: the Keychain key store reads its item without a prompt, as Margin made it, and asks for
/// Touch ID or the login password before it gives the key out. These run against stand-ins for the
/// Keychain and the prompt, so no test reaches either.
final class EncryptionKeysTests: XCTestCase {
    private final class Fake: @unchecked Sendable {
        let lock = NSLock()
        var item: Data?
        var reasons: [String] = []
        var refuse = false
    }

    private func store(_ fake: Fake) -> KeychainEncryptionKeys {
        KeychainEncryptionKeys(calls: .init(
            read: { fake.lock.withLock { fake.item } },
            add: { data in fake.lock.withLock { fake.item = data } },
            ask: { reason in
                try fake.lock.withLock {
                    fake.reasons.append(reason)
                    if fake.refuse { throw CocoaError(.userCancelled) }
                }
            }
        ))
    }

    func testNoItemIsNoKeyAndAsksNothing() async throws {
        let fake = Fake()
        let found = try await store(fake).identity()
        XCTAssertNil(found)
        XCTAssertEqual(fake.reasons, [], "nothing to unlock, so nothing to ask")
    }

    func testAKeptKeyIsGivenOnlyAfterTheOwnerSaysSo() async throws {
        let fake = Fake()
        let made = try await store(fake).make()
        XCTAssertEqual(fake.item, Data(made.encoded.utf8))
        XCTAssertEqual(fake.reasons, [], "making the key asks nothing")
        let found = try await store(fake).identity()
        XCTAssertEqual(found?.encoded, made.encoded)
        XCTAssertEqual(fake.reasons, ["open your encrypted notes"])
    }

    func testARefusedPromptKeepsTheKey() async throws {
        let fake = Fake()
        fake.item = Data(Age.Identity.generate().encoded.utf8)
        fake.refuse = true
        do {
            let found = try await store(fake).identity()
            XCTFail("gave out \(String(describing: found?.encoded.prefix(16))) after a refused prompt")
        } catch {
            XCTAssertEqual((error as? CocoaError)?.code, .userCancelled)
        }
    }

    func testAnItemThatHoldsNoKeySaysSo() async throws {
        let fake = Fake()
        fake.item = Data("not a key".utf8)
        do {
            _ = try await store(fake).identity()
            XCTFail("read a key from bytes that hold none")
        } catch {
            XCTAssertEqual(error.localizedDescription, "The Keychain item for encrypted notes holds no key Margin can read.")
        }
    }
}
