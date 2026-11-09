import XCTest
@testable import Margin

/// MySQL's wire format and statement splitting, with no server (M27.9). `make db-test` runs the driver against one.
final class MySQLProtocolTests: XCTestCase {
    private static func hex(_ text: String) -> Data {
        var data = Data()
        var index = text.startIndex
        while index < text.endIndex {
            let next = text.index(index, offsetBy: 2)
            data.append(UInt8(text[index..<next], radix: 16) ?? 0)
            index = next
        }
        return data
    }

    /// The first packet MySQL 26.10 sent on this Mac.
    private static let greeting = hex("0a32362e31302e300019000000253f35456002762500ffffff0200ffdf15000000000000000000003b09057c3c0d0e3e2c25190f0063616368696e675f736861325f70617373776f726400")

    func testAGreetingGivesTheVersionScrambleAndPlugin() throws {
        let read = try MySQLGreeting.read(Self.greeting)
        XCTAssertEqual(read, MySQLGreeting(version: "26.10.0", connection: 25, scramble: Self.hex("253f3545600276253b09057c3c0d0e3e2c25190f"), capabilities: 0xDFFF_FFFF, plugin: "caching_sha2_password"))
    }

    func testAGreetingThatIsAnErrorSaysWhat() {
        let refusal = Data([0xFF, 0x6A, 0x04]) + Data("Host '10.0.0.9' is not allowed to connect to this MySQL server".utf8)
        XCTAssertThrowsError(try MySQLGreeting.read(refusal)) { error in
            XCTAssertEqual(error as? DatabaseFailure, .refused("Host '10.0.0.9' is not allowed to connect to this MySQL server"))
        }
    }

    func testAGreetingCutShortIsDamaged() {
        XCTAssertThrowsError(try MySQLGreeting.read(Self.greeting.prefix(20))) { error in
            XCTAssertEqual(error as? DatabaseFailure, MySQLReader.damaged)
        }
    }

    /// Worked out with Python's hashlib for the password "pencil" and the scramble 1 to 20.
    func testEachPluginAnswersTheScrambleAsItsDefinitionSays() {
        let scramble = Data(1...20)
        XCTAssertEqual(MySQLAuth.cachingSHA2("pencil", scramble: scramble), Self.hex("804b188f4565dae5617113370e156183c91cfef6dd4714585f8d465f2150b271"))
        XCTAssertEqual(MySQLAuth.nativePassword("pencil", scramble: scramble), Self.hex("cf61fc4b84338d2884baac2131c29caedc133246"))
        XCTAssertEqual(MySQLAuth.cachingSHA2("", scramble: scramble), Data(), "an empty password answers with nothing")
    }

    func testMarginAsksOnlyForWhatTheServerOffers_andNeverForLocalFilesOrSeveralStatements() {
        let asked = MySQLCapability.client(server: 0xFFFF_FFFF, database: true, tls: true)
        XCTAssertEqual(asked & MySQLCapability.localFiles, 0)
        XCTAssertEqual(asked & MySQLCapability.multiStatements, 0)
        XCTAssertNotEqual(asked & MySQLCapability.ssl, 0)
        XCTAssertNotEqual(asked & MySQLCapability.connectWithDatabase, 0)
        XCTAssertEqual(MySQLCapability.client(server: MySQLCapability.protocol41, database: true, tls: true), MySQLCapability.protocol41)
        XCTAssertEqual(MySQLCapability.client(server: 0xFFFF_FFFF, database: false, tls: false) & (MySQLCapability.ssl | MySQLCapability.connectWithDatabase), 0)
    }

    func testAHandshakeResponseCarriesTheUserAuthDatabaseAndPlugin() {
        let caps = MySQLCapability.protocol41 | MySQLCapability.connectWithDatabase | MySQLCapability.pluginAuth
        let response = MySQLFrontend.handshakeResponse(capabilities: caps, user: "ann", auth: Data([9, 8]), database: "app", plugin: "caching_sha2_password")
        XCTAssertEqual(response, Data([0x08, 0x02, 0x08, 0x00, 0, 0, 0, 1, 45]) + Data(count: 23) + Data("ann\0".utf8) + Data([2, 9, 8]) + Data("app\0caching_sha2_password\0".utf8))
    }

    func testAPacketWaitsForItsWholePayload() throws {
        let whole = MySQLFrontend.packet(Data("abc".utf8), sequence: 3)
        XCTAssertEqual(whole, Data([3, 0, 0, 3]) + Data("abc".utf8))
        XCTAssertNil(try MySQLBackend.next(whole.prefix(5)))
        let read = try XCTUnwrap(try MySQLBackend.next(whole + Data([1, 0, 0, 4, 0xFE])))
        XCTAssertEqual(read.sequence, 3)
        XCTAssertEqual(read.payload, Data("abc".utf8))
        XCTAssertEqual(read.used, 7)
    }

    /// A payload of 16 MB less one byte or more spans packets, and one that fills its last packet ends with an empty one.
    func testALongPayloadSpansPacketsBothWays() throws {
        let payload = Data(repeating: 7, count: 0xFF_FFFF)
        let sent = MySQLFrontend.packet(payload, sequence: 0)
        XCTAssertEqual(sent.count, payload.count + 8)
        XCTAssertEqual(sent.suffix(4), Data([0, 0, 0, 1]))
        let read = try XCTUnwrap(try MySQLBackend.next(sent))
        XCTAssertEqual(read.payload, payload)
        XCTAssertEqual(read.sequence, 1)
        XCTAssertEqual(read.used, sent.count)
    }

    func testAPayloadPast64MBIsDamaged() {
        var huge = Data()
        for number in 0..<5 { huge += Data([0xFF, 0xFF, 0xFF, UInt8(number)]) + Data(repeating: 0, count: 0xFF_FFFF) }
        XCTAssertThrowsError(try MySQLBackend.next(huge)) { error in
            XCTAssertEqual(error as? DatabaseFailure, MySQLReader.damaged)
        }
    }

    func testOKEOFAndErrorPacketsRead() throws {
        XCTAssertEqual(try MySQLBackend.done(Data([0x00, 0x03, 0x00, 0x01, 0x20, 0x00, 0x00])), MySQLBackend.Done(affected: 3, status: 0x2001))
        XCTAssertEqual(try MySQLBackend.done(Data([0xFE, 0x00, 0x00, 0x08, 0x00])), MySQLBackend.Done(affected: 0, status: 8))
        XCTAssertEqual(MySQLBackend.message(Data([0xFF, 0x7A, 0x04]) + Data("#42S02Table 't.nowhere' doesn't exist".utf8)), "Table 't.nowhere' doesn't exist")
        XCTAssertTrue(MySQLBackend.ends(Data([0xFE, 0, 0, 2, 0])))
        XCTAssertFalse(MySQLBackend.ends(Data([0x01])))
    }

    func testARowReadsNullsAndLengthEncodedText() throws {
        let row = Data([1, 0x31, 0xFB, 0xFC, 3, 0]) + Data("abc".utf8)
        XCTAssertEqual(try MySQLBackend.row(row, columns: 3), ["1", nil, "abc"])
        XCTAssertThrowsError(try MySQLBackend.row(row + [0], columns: 3), "bytes past the last column are damage")
        XCTAssertThrowsError(try MySQLBackend.row(Data([5, 0x31]), columns: 1), "a length past the packet is damage")
    }

    func testAColumnDefinitionGivesItsName() throws {
        var definition = Data()
        for text in ["def", "t", "notes", "notes", "title", "title"] {
            definition.append(UInt8(text.utf8.count))
            definition.append(contentsOf: Array(text.utf8))
        }
        definition.append(contentsOf: [0x0C, 0x2D, 0, 0, 0, 0, 0, 0xFC, 0, 0, 0, 0, 0])
        XCTAssertEqual(try MySQLBackend.columnName(definition), "title")
    }

    func testStatementsSplitAsTheMySQLClientSplitsThem() {
        XCTAssertEqual(MySQLScript.statements("SELECT 1; SELECT 'a;b' AS `x;y`; SELECT \"c;\\\"d\""), ["SELECT 1", "SELECT 'a;b' AS `x;y`", "SELECT \"c;\\\"d\""])
        XCTAssertEqual(MySQLScript.statements("SELECT 'it''s;'; # a; comment\nSELECT 2 -- and; this\n;SELECT 3--4;"), ["SELECT 'it''s;'", "# a; comment\nSELECT 2 -- and; this", "SELECT 3--4"])
        XCTAssertEqual(MySQLScript.statements("/* a; b */ SELECT 1;\n-- only a comment;\n"), ["/* a; b */ SELECT 1"])
        XCTAssertEqual(MySQLScript.statements("DELIMITER //\nCREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END//\ndelimiter ;\nCALL p();"), ["CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END", "CALL p()"])
        XCTAssertEqual(MySQLScript.statements("SELECT 'DELIMITER //';\nSELECT 2"), ["SELECT 'DELIMITER //'", "SELECT 2"])
        XCTAssertEqual(MySQLScript.statements("SELECT 'open"), ["SELECT 'open"])
        XCTAssertEqual(MySQLScript.statements("SELECT 'a\\';b'; SELECT 2"), ["SELECT 'a\\';b'", "SELECT 2"], "a backslash keeps the quote and the ; after it inside the string")
    }

    func testAReadOnlyRunRefusesStoredCodeAndExecutableComments() {
        for statement in ["CALL escape()", "call escape", "  -- note\nCALL escape()", "/* c */ CALL x()", "EXECUTE s", "execute s USING @a", "BEGIN NOT ATOMIC DELETE FROM t; END"] {
            XCTAssertEqual(MySQLScript.refusal(statement), "A read-only run does not call stored procedures, which can end the read-only transaction and write. Run it from a connection that allows writes.", statement)
        }
        for statement in ["/*!50000 SET SESSION TRANSACTION READ WRITE */", "SELECT 1 /*!, 2 */", "/*M!100000 COMMIT */"] {
            XCTAssertEqual(MySQLScript.refusal(statement), "MySQL runs the code in a /*! */ comment, so a read-only run leaves it out. Run it from a connection that allows writes.", statement)
        }
        // M28.F2: these write a file on the server, which a read-only transaction does not stop.
        for statement in ["SELECT * FROM notes INTO OUTFILE '/tmp/x'", "select 1 into dumpfile '/tmp/y'", "SELECT a INTO\n  OUTFILE 'z' FROM t"] {
            XCTAssertEqual(MySQLScript.refusal(statement), "A read-only run does not write files on the server, which INTO OUTFILE and INTO DUMPFILE do. Run it from a connection that allows writes.", statement)
        }
        for statement in ["SELECT 'CALL x()'", "SELECT `call`", "BEGIN", "SELECT 1 /* ! not code */", "SELECT '/*!50000 x */'", "PREPARE s FROM 'SELECT 1'", "SHOW CREATE PROCEDURE p", "SELECT 'INTO OUTFILE'", "SELECT a INTO @v FROM t"] {
            XCTAssertNil(MySQLScript.refusal(statement), statement)
        }
    }

    func testAServerOffThisMacAlwaysGetsCheckedTLS_andOneOnItGetsTLSWhenItOffersIt() {
        XCTAssertEqual(MySQLDriver.security(host: "db.example.com", transport: .standard), .checked(anchors: []))
        XCTAssertEqual(MySQLDriver.security(host: "10.0.0.5", transport: .standard), .checked(anchors: []))
        XCTAssertEqual(MySQLDriver.security(host: "127.0.0.1", transport: .standard), .unchecked)
        XCTAssertEqual(MySQLDriver.security(host: "localhost", transport: .standard), .unchecked)
    }

    func testTheImportLeavesOutTheRowCounter() {
        XCTAssertEqual(MySQLDriver.withoutCounter("CREATE TABLE `a` (\n  `id` int NOT NULL AUTO_INCREMENT\n) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4"), "CREATE TABLE `a` (\n  `id` int NOT NULL AUTO_INCREMENT\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4")
    }

    func testAMySQLConnectionGetsTheMySQLDriver() {
        let connection = Connection(id: UUID(), name: "my", engine: .mysql, host: "db", port: nil, database: "app", user: "me", environment: .development)
        XCTAssertTrue(DatabaseDrivers.make(connection) is MySQLDriver)
    }
}
