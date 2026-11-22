import XCTest
@testable import Margin

final class LaunchOptionsTests: XCTestCase {
    func testNotesRootComesFromTheArgumentAfterTheFlag() {
        let options = LaunchOptions(arguments: ["/Applications/Margin.app/Contents/MacOS/Margin", "-MarginNotesRoot", "/tmp/notes"])
        XCTAssertEqual(options.notesRoot, URL(fileURLWithPath: "/tmp/notes", isDirectory: true))
    }

    func testAShotsCaretComesFromTheArgumentAfterItsFlag() {
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginCaret", "table:users>id:uuid.pk", "-MarginCommand", "outline"]).caret, "table:users>id:uuid.pk")
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginCommand", "outline"]).caret)
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginCaret"]).caret, "a flag with nothing after it sets nothing")
    }

    func testTheMemoryProbesQueryFlagsComeFromTheArgumentsAfterThem() {
        let options = LaunchOptions(arguments: ["Margin", "-MarginDatabase", "/tmp/probe.db", "-MarginRunQuery", "WITH RECURSIVE", "-MarginQueryLog", "/tmp/rows.txt"])
        XCTAssertEqual(options.probeDatabase, "/tmp/probe.db")
        XCTAssertEqual(options.runQuery, "WITH RECURSIVE")
        XCTAssertEqual(options.queryLog, URL(fileURLWithPath: "/tmp/rows.txt"))
        let plain = LaunchOptions(arguments: ["Margin", "-MarginDatabase"])
        XCTAssertNil(plain.probeDatabase)
        XCTAssertFalse(plain.probeWrites, "the probe connection is read-only unless a shot asks")
        XCTAssertTrue(LaunchOptions(arguments: ["Margin", "-MarginDatabase", "/tmp/probe.db", "-MarginDatabaseWrites"]).probeWrites)
        XCTAssertNil(plain.runQuery)
        XCTAssertNil(plain.queryLog)
    }

    func testNotesRootIsNilWithoutTheFlagOrItsValue() {
        XCTAssertNil(LaunchOptions(arguments: ["Margin"]).notesRoot)
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginNotesRoot"]).notesRoot)
    }

    func testEachWorkspaceFlagNamesAFolderInOrder() {
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginWorkspace", "/tmp/Work", "-MarginWorkspace", "/tmp/Stick", "-MarginWorkspace"]).workspaces, [
            URL(fileURLWithPath: "/tmp/Work", isDirectory: true), URL(fileURLWithPath: "/tmp/Stick", isDirectory: true),
        ])
        XCTAssertEqual(LaunchOptions(arguments: ["Margin"]).workspaces, [])
    }

    func testPanelWidthComesFromTheArgumentAfterTheFlag() {
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginPanelWidth", "480"]).panelWidth, 480)
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginPanelWidth", "wide"]).panelWidth)
    }

    func testPanelProbeOutputComesFromTheArgumentAfterTheFlag() {
        let options = LaunchOptions(arguments: ["Margin", "-MarginPanelProbe", "/tmp/perf/panel-open.json"])
        XCTAssertEqual(options.panelProbeOutput, URL(fileURLWithPath: "/tmp/perf/panel-open.json"))
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginPanelProbe"]).panelProbeOutput)
    }

    func testTrashFolderComesFromTheArgumentAfterTheFlag() {
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginTrash", "/tmp/trash"]).trashFolder, URL(fileURLWithPath: "/tmp/trash", isDirectory: true))
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginTrash"]).trashFolder)
    }

    func testFinderLogComesFromTheArgumentAfterTheFlag() {
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginFinderLog", "/tmp/finder.txt"]).finderLog, URL(fileURLWithPath: "/tmp/finder.txt"))
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginFinderLog"]).finderLog)
    }

    func testSearchComesFromTheArgumentAfterTheFlag() {
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginSearch", "zebra"]).search, "zebra")
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginSearch"]).search)
        XCTAssertTrue(LaunchOptions(arguments: ["Margin", "-MarginShowMarks"]).showMarks)
        XCTAssertFalse(LaunchOptions(arguments: ["Margin"]).showMarks)
        // M33.1: make shot WITHOUTMARKS=1 turns Edit Without Marks on for the shot's own instance.
        XCTAssertEqual([LaunchOptions(arguments: ["Margin", "-MarginWithoutMarks"]).withoutMarks, LaunchOptions(arguments: ["Margin"]).withoutMarks], [true, false])
    }

    func testFirstRunFlag() {
        XCTAssertTrue(LaunchOptions(arguments: ["Margin", "-MarginFirstRun"]).firstRun)
        XCTAssertFalse(LaunchOptions(arguments: ["Margin"]).firstRun)
    }

    func testShowPanelAndAppearanceFlagsForScreenshots() {
        let options = LaunchOptions(arguments: ["Margin", "-MarginShowPanel", "-MarginAppearance", "dark"])
        XCTAssertTrue(options.showPanel)
        XCTAssertEqual(options.appearance, .darkAqua)
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginAppearance", "light"]).appearance, .aqua)
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginAppearance", "sepia"]).appearance)
        XCTAssertFalse(LaunchOptions(arguments: ["Margin"]).showPanel)
    }

    // DebugCommand exists only in Debug builds; the Perf build compiles these tests without it.
    #if DEBUG
    func testToggleURLParsesAndOtherURLsDoNot() throws {
        XCTAssertEqual(DebugCommand(url: try XCTUnwrap(URL(string: "margin://toggle"))), .toggle)
        XCTAssertNil(DebugCommand(url: try XCTUnwrap(URL(string: "margin://quit"))))
        XCTAssertNil(DebugCommand(url: try XCTUnwrap(URL(string: "https://toggle"))))
    }

    func testOpenURLCarriesAPercentDecodedRelativePath() throws {
        XCTAssertEqual(DebugCommand(url: try XCTUnwrap(URL(string: "margin://open?path=Journal/Caf%C3%A9%20notes.md"))), .open(path: "Journal/Café notes.md"))
        XCTAssertNil(DebugCommand(url: try XCTUnwrap(URL(string: "margin://open"))))
        XCTAssertNil(DebugCommand(url: try XCTUnwrap(URL(string: "margin://open?path="))))
    }

    /// M39.3: margin://help opens Margin Help, at the page a path after it names.
    func testHelpURLCarriesThePageItNames() throws {
        XCTAssertEqual(DebugCommand(url: try XCTUnwrap(URL(string: "margin://help"))), .help(slug: nil))
        XCTAssertEqual(DebugCommand(url: try XCTUnwrap(URL(string: "margin://help/schema-blocks"))), .help(slug: "schema-blocks"))
        XCTAssertEqual(DebugCommand(url: try XCTUnwrap(URL(string: "margin://help/schema-blocks/naming"))), .help(slug: "schema-blocks/naming"))
    }

    /// M0-P3-4: margin://open names a note under the root, never an absolute path or one with `..`.
    func testOpenURLRefusesAbsolutePathsAndDotDot() throws {
        for path in ["/etc/hosts", "../x.md", "a/../../x.md", "a/.."] {
            let url = try XCTUnwrap(URL(string: "margin://open?path=\(path.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? path)"))
            XCTAssertNil(DebugCommand(url: url), path)
        }
        XCTAssertEqual(DebugCommand(url: try XCTUnwrap(URL(string: "margin://open?path=a/b.md"))), .open(path: "a/b.md"))
    }

    #endif

    func testModeFlagForScreenshots() {
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginMode", "split"]).mode, .split)
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginMode", "sideways"]).mode)
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginFind", "two words"]).find, "two words")
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginFind"]).find)
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginAIReply", "A reply"]).aiReply, "A reply")
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginAIReply"]).aiReply)
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginUpdateOffer", "0.1.8"]).updateOffer, "0.1.8")
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginUpdateOffer"]).updateOffer)
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginCommand", "outline"]).command, "outline")
        XCTAssertNil(LaunchOptions(arguments: ["Margin"]).command)
        let probes = LaunchOptions(arguments: ["Margin", "-MarginLaunchProbe", "/tmp/launch.json", "-MarginOpenProbe", "/tmp/open.json", "-MarginOpen", "Big.md"])
        XCTAssertEqual(probes.launchProbeOutput, URL(fileURLWithPath: "/tmp/launch.json"))
        XCTAssertEqual(probes.openProbeOutput, URL(fileURLWithPath: "/tmp/open.json"))
        XCTAssertEqual(probes.openAtLaunch, "Big.md")
        XCTAssertNil(LaunchOptions(arguments: ["Margin"]).mode)
    }
}
