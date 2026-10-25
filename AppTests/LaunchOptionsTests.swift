import XCTest
@testable import Margin

final class LaunchOptionsTests: XCTestCase {
    func testNotesRootComesFromTheArgumentAfterTheFlag() {
        let options = LaunchOptions(arguments: ["/Applications/Margin.app/Contents/MacOS/Margin", "-MarginNotesRoot", "/tmp/notes"])
        XCTAssertEqual(options.notesRoot, URL(fileURLWithPath: "/tmp/notes", isDirectory: true))
    }

    func testNotesRootIsNilWithoutTheFlagOrItsValue() {
        XCTAssertNil(LaunchOptions(arguments: ["Margin"]).notesRoot)
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginNotesRoot"]).notesRoot)
    }

    func testToggleURLParsesAndOtherURLsDoNot() throws {
        XCTAssertEqual(DebugCommand(url: try XCTUnwrap(URL(string: "margin://toggle"))), .toggle)
        XCTAssertNil(DebugCommand(url: try XCTUnwrap(URL(string: "margin://quit"))))
        XCTAssertNil(DebugCommand(url: try XCTUnwrap(URL(string: "https://toggle"))))
    }
}
