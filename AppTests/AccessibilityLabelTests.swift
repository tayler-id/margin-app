import AppKit
import XCTest
@testable import Margin

/// VoiceOver names every control in the panel in plain words, not by its identifier.
@MainActor
final class AccessibilityLabelTests: XCTestCase {
    func testEveryPanelControlHasALabel() {
        let list = NoteListController()
        let host = EditorContainerView()
        let panel = PanelController(editor: host, list: list.view)
        XCTAssertEqual(panel.searchField.accessibilityLabel(), "Search or create")
        XCTAssertEqual(list.tableView.accessibilityLabel(), "Notes")
        XCTAssertEqual(list.scopeButton.accessibilityLabel(), "Folder")
        XCTAssertEqual(panel.pinButton.accessibilityLabel(), "Pin panel")
        panel.togglePin()
        XCTAssertEqual(panel.pinButton.accessibilityLabel(), "Unpin panel")
        XCTAssertEqual(EditorHost(webRoot: FileManager.default.temporaryDirectory).container.accessibilityLabel(), "Note editor")
    }
}
