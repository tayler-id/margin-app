import XCTest
@testable import Margin

/// M42.31 and M42.5: the Keychain key store reads its item without a prompt, as Margin made it, and
/// asks for Touch ID or the login password before it gives the keys out. These run against stand-ins
/// for the Keychain and the prompt, so no test reaches either.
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
            write: { data in fake.lock.withLock { fake.item = data } },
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
        let found = try await store(fake).identities()
        XCTAssertEqual(found.map(\.encoded), [])
        XCTAssertEqual(fake.reasons, [], "nothing to unlock, so nothing to ask")
    }

    func testAKeptKeyIsGivenOnlyAfterTheOwnerSaysSo() async throws {
        let fake = Fake()
        let made = try await store(fake).make()
        XCTAssertEqual(fake.item, Data((made.encoded + "\n").utf8))
        XCTAssertEqual(fake.reasons, [], "making the key asks nothing")
        let found = try await store(fake).identities()
        XCTAssertEqual(found.map(\.encoded), [made.encoded])
        XCTAssertEqual(fake.reasons, ["open your encrypted notes"])
    }

    func testARefusedPromptKeepsTheKey() async throws {
        let fake = Fake()
        fake.item = Data(Age.Identity.generate().encoded.utf8)
        fake.refuse = true
        do {
            let found = try await store(fake).identities()
            XCTFail("gave out \(found.count) keys after a refused prompt")
        } catch {
            XCTAssertEqual((error as? CocoaError)?.code, .userCancelled)
        }
    }

    func testAnItemThatHoldsNoKeySaysSo() async throws {
        let fake = Fake()
        fake.item = Data("not a key".utf8)
        do {
            _ = try await store(fake).identities()
            XCTFail("read a key from bytes that hold none")
        } catch {
            XCTAssertEqual(error.localizedDescription, "The Keychain item for encrypted notes holds no key Margin can read.")
        }
    }

    func testAddedKeysFollowTheOwnOnceEach() async throws {
        let fake = Fake()
        let own = try await store(fake).make()
        let other = Age.Identity.generate()
        try await store(fake).add([other, own, other])
        let found = try await store(fake).identities()
        XCTAssertEqual(found.map(\.encoded), [own.encoded, other.encoded])
    }

    /// M42-P1-1: a second `make` keeps the key the item already holds, after the prompt.
    func testMakingAKeyWhenOneIsKeptGivesTheKeptOne() async throws {
        let fake = Fake()
        let first = try await store(fake).make()
        let second = try await store(fake).make()
        XCTAssertEqual(second.encoded, first.encoded)
        XCTAssertEqual(fake.item, Data((first.encoded + "\n").utf8))
        XCTAssertEqual(fake.reasons, ["open your encrypted notes"], "handing out a kept key asks first")
    }

    func testAKeyFileReadsAsAgeKeygenWritesIt() throws {
        let one = Age.Identity.generate()
        let two = Age.Identity.generate()
        let text = AgeKeyFile.text(for: [one, two], exported: Date(timeIntervalSince1970: 1_795_000_000))
        let recipients = try [one, two].map { try XCTUnwrap($0.recipient).encoded }
        XCTAssertEqual(text, "# Margin's key for encrypted notes, exported 2026-11-18T11:06:40Z\n# public key: \(recipients[0])\n\(one.encoded)\n# public key: \(recipients[1])\n\(two.encoded)\n")
        XCTAssertEqual(AgeKeyFile.identities(in: text).map(\.encoded), [one.encoded, two.encoded])
        XCTAssertEqual(AgeKeyFile.identities(in: "# created: 2026-11-01T10:00:00Z\r\n\r\n  \(one.encoded)  \r\nnot a key\n").map(\.encoded), [one.encoded])
    }
}
