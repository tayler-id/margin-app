import XCTest
@testable import Margin

final class PostgresScriptTests: XCTestCase {
    private func check(_ sql: String, _ expected: [String], file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertEqual(PostgresScript.statements(sql), expected, file: file, line: line)
    }

    func testSemicolonsSplitStatements() {
        check("SELECT 1; SELECT 2", ["SELECT 1", "SELECT 2"])
        check("SET default_transaction_read_only = off; DELETE FROM notes", ["SET default_transaction_read_only = off", "DELETE FROM notes"])
        check("  SELECT 1 ;\n\nSELECT 2;\n", ["SELECT 1", "SELECT 2"])
    }

    func testBlankAndCommentOnlyPiecesAreNoStatement() {
        check(";; -- only a remark\n ; /* and this */ ;", [])
        check("", [])
        check("SELECT 1; -- done", ["SELECT 1"])
    }

    func testASemicolonInAStringOrQuotedNameStaysPut() {
        check("SELECT 'a;b'; SELECT 2", ["SELECT 'a;b'", "SELECT 2"])
        check("SELECT 'it''s; here'; SELECT 2", ["SELECT 'it''s; here'", "SELECT 2"])
        check("SELECT \"odd;name\" FROM t; SELECT 2", ["SELECT \"odd;name\" FROM t", "SELECT 2"])
        check("SELECT \"a\"\";b\"; SELECT 2", ["SELECT \"a\"\";b\"", "SELECT 2"])
    }

    func testOnlyAnEStringTakesBackslashEscapes() {
        check("SELECT E'\\';'; SELECT 2", ["SELECT E'\\';'", "SELECT 2"])
        check("SELECT e'\\\\'; SELECT 2", ["SELECT e'\\\\'", "SELECT 2"])
        check("SELECT '\\'; SELECT 2", ["SELECT '\\'", "SELECT 2"])
        check("SELECT some'\\'; SELECT 2", ["SELECT some'\\'", "SELECT 2"])
        check("SELECT E'it''s \\'; x'; SELECT 2", ["SELECT E'it''s \\'; x'", "SELECT 2"])
    }

    func testDollarQuotesHoldSemicolons() {
        check("CREATE FUNCTION f() RETURNS int AS $$ SELECT 1; $$ LANGUAGE sql; SELECT 2", ["CREATE FUNCTION f() RETURNS int AS $$ SELECT 1; $$ LANGUAGE sql", "SELECT 2"])
        check("DO $body$ BEGIN PERFORM 1; END $body$; SELECT 2", ["DO $body$ BEGIN PERFORM 1; END $body$", "SELECT 2"])
        check("SELECT $a$ $$; $a$; SELECT 2", ["SELECT $a$ $$; $a$", "SELECT 2"])
    }

    func testADollarThatOpensNoQuoteIsText() {
        check("SELECT $1; SELECT 2", ["SELECT $1", "SELECT 2"])
        check("SELECT a$b$c FROM t; SELECT 2", ["SELECT a$b$c FROM t", "SELECT 2"])
    }

    func testCommentsHoldSemicolons() {
        check("SELECT 1; -- a; b\nSELECT 2", ["SELECT 1", "-- a; b\nSELECT 2"])
        check("/* a /* b; */ c; */ SELECT 1; SELECT 2", ["/* a /* b; */ c; */ SELECT 1", "SELECT 2"])
    }

    func testTextOutsideASCIIComesBackWhole() {
        check("SELECT 'é;ü'; SELECT 'ñ'", ["SELECT 'é;ü'", "SELECT 'ñ'"])
    }

    func testAnUnclosedStringRunsToTheEnd() {
        check("SELECT 'open; SELECT 2", ["SELECT 'open; SELECT 2"])
    }
}
