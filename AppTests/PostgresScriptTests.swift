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

    /// M28.F2: a read-only transaction lets COPY write a server file or run a program, and lets a DO
    /// block or lo_export do the same, so a read-only run refuses them.
    func testStatementsThatWriteOnTheServerAreRefused() {
        let copy = "A read-only run does not write files or run programs on the server, which COPY TO a file or a program does. Run it from a connection that allows writes."
        for sql in ["COPY notes TO '/tmp/x'", "copy notes to '/tmp/x' with (format csv)", "COPY (SELECT 1) TO PROGRAM 'touch /tmp/y'", "COPY notes FROM PROGRAM 'id'", "COPY (SELECT 'a' SIMILAR TO 'b') TO E'/tmp/\\'z'", "/* first */ COPY notes TO $$/tmp/w$$"] {
            XCTAssertEqual(PostgresScript.refusal(sql), copy, sql)
        }
        let code = "A read-only run does not run DO blocks or lo_export, which can write files on the server. Run it from a connection that allows writes."
        for sql in ["DO $$ BEGIN EXECUTE 'COPY notes TO ''/tmp/x'''; END $$", "do language plpgsql $f$ BEGIN END $f$", "SELECT lo_export(16384, '/tmp/x')", "SELECT pg_catalog.LO_EXPORT (1, '/tmp/x')"] {
            XCTAssertEqual(PostgresScript.refusal(sql), code, sql)
        }
        for sql in ["COPY notes TO STDOUT", "COPY (SELECT 'TO' FROM t WHERE a SIMILAR TO 'b') TO STDOUT WITH (FORMAT csv)", "SELECT 'COPY notes TO ''/tmp/x'''", "SELECT \"do\" FROM t", "SELECT 1 -- DO this later", "SELECT $$lo_export$$", "SELECT lo_exported FROM t", "COPY notes FROM STDIN"] {
            XCTAssertNil(PostgresScript.refusal(sql), sql)
        }
    }
}
