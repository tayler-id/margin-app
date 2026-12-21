import XCTest
@testable import Margin

final class PostgresProtocolTests: XCTestCase {
    func testStartupNamesTheUserAndDatabase() {
        let bytes = PostgresFrontend.startup([("user", "a"), ("database", "b")])
        XCTAssertEqual(bytes, Data([0, 0, 0, 27, 0, 3, 0, 0]) + Data("user\0a\0database\0b\0\0".utf8))
    }

    func testOneStatementGoesAsParseBindDescribeExecuteSync() {
        let bytes = PostgresFrontend.extended("SELECT 1", maxRows: 5)
        let parse = Data([0x50, 0, 0, 0, 16, 0]) + Data("SELECT 1\0".utf8) + Data([0, 0])
        let bind = Data([0x42, 0, 0, 0, 12, 0, 0, 0, 0, 0, 0, 0, 0])
        let describe = Data([0x44, 0, 0, 0, 6, 0x50, 0])
        let execute = Data([0x45, 0, 0, 0, 9, 0, 0, 0, 0, 5])
        let sync = Data([0x53, 0, 0, 0, 4])
        XCTAssertEqual(bytes, parse + bind + describe + execute + sync)
    }

    func testCancelCarriesTheBackendKey() {
        let bytes = PostgresFrontend.cancel(process: 0x0102_0304, secret: 0x0A0B_0C0D)
        XCTAssertEqual(bytes, Data([0, 0, 0, 16, 0x04, 0xD2, 0x16, 0x2E, 1, 2, 3, 4, 0x0A, 0x0B, 0x0C, 0x0D]))
    }

    func testAMessageIsCutFromTheBufferOnlyWhenWhole() throws {
        let whole = try XCTUnwrap(PostgresBackend.next(Data([0x5A, 0, 0, 0, 5, 0x49, 0x99])))
        XCTAssertEqual(whole.type, 0x5A)
        XCTAssertEqual(whole.body, Data([0x49]))
        XCTAssertEqual(whole.used, 6)
        XCTAssertNil(try PostgresBackend.next(Data([0x5A, 0, 0, 0])))
        XCTAssertNil(try PostgresBackend.next(Data([0x5A, 0, 0, 0, 5])))
        let slice = Data([7, 7, 0x5A, 0, 0, 0, 4]).dropFirst(2)
        let sliced = try XCTUnwrap(PostgresBackend.next(slice))
        XCTAssertEqual(sliced.type, 0x5A)
        XCTAssertEqual(sliced.body, Data())
        XCTAssertEqual(sliced.used, 5)
    }

    func testABadOrHugeLengthIsRefused() {
        XCTAssertThrowsError(try PostgresBackend.next(Data([0x5A, 0, 0, 0, 3])))
        XCTAssertThrowsError(try PostgresBackend.next(Data([0x44, 0x7F, 0xFF, 0xFF, 0xFF])))
    }

    private static func field(_ name: String) -> Data { Data(name.utf8) + [0] + Data(count: 18) }

    func testRowDescriptionGivesColumnNames() throws {
        let body = Data([0, 2]) + Self.field("id") + Self.field("título")
        XCTAssertEqual(try PostgresBackend.columns(body), ["id", "título"])
    }

    func testADataRowKeepsNullApartFromText() throws {
        XCTAssertEqual(try PostgresBackend.row(Data([0, 3, 0, 0, 0, 1, 0x31, 0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0])), ["1", nil, ""])
    }

    func testAShortOrDamagedRowIsRefusedWithoutACrash() {
        XCTAssertThrowsError(try PostgresBackend.row(Data([0, 2, 0, 0, 0, 1, 0x31])))
        XCTAssertThrowsError(try PostgresBackend.row(Data([0, 1, 0, 0, 0, 9, 0x31])))
        XCTAssertThrowsError(try PostgresBackend.row(Data([0, 1, 0xFF, 0xFF, 0xFF, 0xFE])))
        XCTAssertThrowsError(try PostgresBackend.columns(Data([0, 1]) + Data("id".utf8)))
    }

    func testAnErrorResponseGivesItsFields() {
        let body = Data("SERROR\0C42P01\0Mrelation \"nowhere\" does not exist\0\0".utf8)
        let fields = PostgresBackend.fields(body)
        XCTAssertEqual(fields[UInt8(ascii: "C")], "42P01")
        XCTAssertEqual(fields[UInt8(ascii: "M")], "relation \"nowhere\" does not exist")
    }

    func testACommandTagGivesTheRowsItChanged() {
        XCTAssertEqual(PostgresBackend.affected("INSERT 0 5"), 5)
        XCTAssertEqual(PostgresBackend.affected("DELETE 3"), 3)
        XCTAssertEqual(PostgresBackend.affected("UPDATE 0"), 0)
        XCTAssertEqual(PostgresBackend.affected("SELECT 10"), 10)
        XCTAssertNil(PostgresBackend.affected("CREATE TABLE"))
    }

    /// RFC 7677's example exchange, so the proof and the server's signature match a second implementation.
    func testSCRAMMatchesTheRFCExample() throws {
        let client = SCRAMClient(nonce: "rOprNGfwEbeRWgbNEkqO", user: "user")
        XCTAssertEqual(client.first, "n,,n=user,r=rOprNGfwEbeRWgbNEkqO")
        let reply = try client.final(serverFirst: "r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096", password: "pencil")
        XCTAssertEqual(reply.message, "c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,p=dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=")
        XCTAssertEqual(reply.serverFinal, "v=6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=")
    }

    func testPostgreSQLsSCRAMSendsNoUserName() {
        XCTAssertEqual(SCRAMClient(nonce: "abc").first, "n,,n=,r=abc")
    }

    func testABadChallengeIsRefused() {
        let client = SCRAMClient(nonce: "mine")
        for challenge in ["r=theirs,s=c2FsdA==,i=4096", "r=mineX,i=4096", "r=mineX,s=c2FsdA==", "r=mineX,s=c2FsdA==,i=0", "m=ext,r=mineX,s=c2FsdA==,i=4096", "r=mine,s=c2FsdA==,i=4096"] {
            XCTAssertThrowsError(try client.final(serverFirst: challenge, password: "p"), challenge)
        }
    }

    func testSASLprepMapsPasswordsAsPostgreSQLDoes() {
        XCTAssertEqual(SCRAMClient.prepared("pencil"), "pencil")
        XCTAssertEqual(SCRAMClient.prepared("a\u{7}b"), "a\u{7}b")
        XCTAssertEqual(SCRAMClient.prepared("pa\u{FB01}"), "pafi")
        XCTAssertEqual(SCRAMClient.prepared("a\u{00A0}b"), "a b")
        // NFKC leaves this space alone, so only the mapping turns it into one.
        XCTAssertEqual(SCRAMClient.prepared("a\u{1680}b"), "a b")
        XCTAssertEqual(SCRAMClient.prepared("a\u{00AD}b"), "ab")
        // Swift calls the two forms equal, so compare the bytes that get hashed.
        XCTAssertEqual(Array(SCRAMClient.prepared("e\u{0301}").utf8), [0xC3, 0xA9])
        XCTAssertEqual(SCRAMClient.prepared("\u{2163}"), "IV")
        // Private use is prohibited, so the password goes raw, ligature and all.
        XCTAssertEqual(SCRAMClient.prepared("\u{FB01}\u{E000}"), "\u{FB01}\u{E000}")
    }

    func testOnlyThisMacSkipsTLS() {
        for host in ["localhost", "LOCALHOST", "localhost.", "127.0.0.1", "127.4.5.6", "::1", "[::1]", "0:0:0:0:0:0:0:1"] {
            XCTAssertTrue(PostgresHost.isLoopback(host), host)
        }
        for host in ["", "db.example.com", "10.0.0.5", "127.0.0.1.example.com", "localhost.example.com", "::2"] {
            XCTAssertFalse(PostgresHost.isLoopback(host), host)
        }
    }
}
