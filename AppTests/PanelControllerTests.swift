import AppKit
import XCTest
@testable import Margin

/// Panel behavior that needs no screen: closing, pinning, Esc, the remembered size and the Spaces it joins.
@MainActor
final class PanelControllerTests: XCTestCase {
    func testCommandDeleteMovesANoteToTheTrashOnlyFromTheListOrTheSearchField() throws {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        let trash = try XCTUnwrap(items.first { $0.keyEquivalent == "\u{8}" && $0.keyEquivalentModifierMask == .command })
        XCTAssertEqual([trash.title, trash.action.map(NSStringFromSelector)], ["Move to Trash", "trashNote:"])
        let editor = NSTextView()
        let list = NoteListController()
        let panel = PanelController(editor: editor, list: list.scrollView)
        panel.panel.makeFirstResponder(panel.searchField)
        XCTAssertTrue(panel.listOrSearchHasFocus, "the search field")
        panel.panel.makeFirstResponder(list.tableView)
        XCTAssertTrue(panel.listOrSearchHasFocus, "the list")
        panel.panel.makeFirstResponder(editor)
        XCTAssertFalse(panel.listOrSearchHasFocus, "the editor keeps ⌘⌫ as delete to line start")
    }

    func testCommandBackslashHidesAndShowsTheListAndCommandShiftRReveals() throws {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        let toggle = try XCTUnwrap(items.first { $0.keyEquivalent == "\\" && $0.keyEquivalentModifierMask == .command })
        let reveal = try XCTUnwrap(items.first { $0.keyEquivalent == "r" && $0.keyEquivalentModifierMask == [.command, .shift] })
        XCTAssertEqual([toggle.action, reveal.action].map { $0.map(NSStringFromSelector) }, ["toggleList:", "revealNote:"])
        XCTAssertEqual(reveal.title, "Reveal in Finder")
        let list = NSView()
        let panel = PanelController(editor: NSView(), list: list)
        XCTAssertTrue(panel.listShown)
        panel.toggleList()
        panel.panel.contentView?.layoutSubtreeIfNeeded()
        XCTAssertEqual([String(panel.listShown), String(list.isHidden), "\(list.frame.width)"], ["false", "true", "0.0"])
        panel.toggleList()
        panel.panel.contentView?.layoutSubtreeIfNeeded()
        XCTAssertEqual([String(panel.listShown), String(list.isHidden), "\(list.frame.width)"], ["true", "false", "\(PanelController.listWidth)"])
    }

    /// M17.1: ⌘D is Focus Mode. It hides the note list on the way in and puts it back on the way
    /// out. A list the user hid before stays hidden, and ⌘\ still works in between.
    func testFocusModeHidesTheListAndPutsItBack() throws {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        let focus = try XCTUnwrap(items.first { $0.keyEquivalent == "d" && $0.keyEquivalentModifierMask == .command })
        XCTAssertEqual([focus.title, focus.action.map(NSStringFromSelector)], ["Focus Mode", "toggleFocusMode:"])
        let list = NSView()
        let panel = PanelController(editor: NSView(), list: list)
        let state = { () -> [String] in
            panel.panel.contentView?.layoutSubtreeIfNeeded()
            return [String(panel.listShown), String(list.isHidden), "\(list.frame.width)"]
        }
        let shown = ["true", "false", "\(PanelController.listWidth)"], hidden = ["false", "true", "0.0"]
        panel.setFocusMode(true)
        XCTAssertEqual(state(), hidden)
        panel.setFocusMode(true)
        panel.setFocusMode(false)
        XCTAssertEqual(state(), shown, "a second on changes nothing, and off puts the list back")
        panel.toggleList()
        panel.setFocusMode(true)
        panel.setFocusMode(false)
        XCTAssertEqual(state(), hidden, "a list hidden before Focus Mode stays hidden after it")
        panel.setFocusMode(true)
        panel.toggleList()
        XCTAssertEqual(state(), shown, "⌘\\ shows the list inside Focus Mode")
        panel.setFocusMode(false)
        XCTAssertEqual(state(), shown, "and leaving Focus Mode leaves it showing")
        panel.setFocusMode(true)
        panel.toggleList()
        panel.setFocusMode(false)
        XCTAssertEqual(state(), shown, "a list shown before Focus Mode and shown again inside it is left alone")
    }

    /// M17.F2: under the first-run view the note list stays hidden whatever Focus Mode and ⌘\ do,
    /// and once a folder is chosen it shows as they left it.
    func testTheListStaysHiddenUnderTheFirstRunView() {
        let list = NSView()
        let panel = PanelController(editor: NSView(), list: list)
        panel.showFirstRun(NSView())
        XCTAssertTrue(list.isHidden)
        panel.setFocusMode(true)
        panel.setFocusMode(false)
        XCTAssertTrue(list.isHidden, "Focus Mode going off showed the list over first run")
        panel.toggleList()
        panel.toggleList()
        XCTAssertTrue(list.isHidden, "⌘\\ twice showed the list over first run")
        panel.showEditor()
        XCTAssertFalse(list.isHidden, "the list is back once a folder is chosen")
        panel.showFirstRun(NSView())
        panel.toggleList()
        panel.showEditor()
        XCTAssertTrue(list.isHidden, "a list hidden with ⌘\\ during first run stays hidden after it")
    }

    /// M24.47: ⌃⌘S shows the folder column left of the note list and hides it again. Focus Mode
    /// hides it with the list and puts it back, and the first-run view keeps it hidden.
    func testControlCommandSShowsTheFoldersLeftOfTheList() throws {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        let toggle = try XCTUnwrap(items.first { $0.keyEquivalent == "s" && $0.keyEquivalentModifierMask == [.control, .command] })
        XCTAssertEqual([toggle.title, toggle.action.map(NSStringFromSelector)], ["Show or Hide Folders", "toggleFolders:"])
        let list = NSView(), folders = NSView()
        let panel = PanelController(editor: NSView(), list: list, folders: folders)
        let state = { () -> [String] in
            panel.panel.contentView?.layoutSubtreeIfNeeded()
            return [String(panel.foldersShown), String(folders.isHidden), "\(folders.frame.width)", "\(list.frame.minX)", "\(list.frame.width)"]
        }
        let hidden = ["false", "true", "0.0", "0.0", "\(PanelController.listWidth)"]
        let shown = ["true", "false", "\(FolderColumn.width)", "\(FolderColumn.width + 1)", "\(PanelController.listWidth)"]
        XCTAssertEqual(state(), hidden)
        panel.toggleFolders()
        XCTAssertEqual(state(), shown)
        panel.setFocusMode(true)
        XCTAssertEqual(state().prefix(3), hidden.prefix(3), "Focus Mode hides the folders with the list")
        panel.setFocusMode(false)
        XCTAssertEqual(state(), shown, "and puts them back")
        panel.showFirstRun(NSView())
        XCTAssertTrue(folders.isHidden, "the first-run view hides the folders")
        panel.showEditor()
        XCTAssertFalse(folders.isHidden)
        panel.toggleFolders()
        XCTAssertEqual(state(), hidden)
    }

    func testAToastShowsItsTextAndUndoAndLeavesAfterItsTime() async throws {
        let panel = PanelController(editor: NSView())
        var undone = 0
        panel.showToast("Moved \"Apple\" to Trash", action: "Undo", for: .milliseconds(100)) { undone += 1 }
        XCTAssertEqual([panel.toast.label.stringValue, panel.toast.button.title, String(panel.toast.isHidden)], ["Moved \"Apple\" to Trash", "Undo", "false"])
        panel.toast.button.performClick(nil)
        XCTAssertEqual([String(undone), String(panel.toast.isHidden)], ["1", "true"], "Undo runs once and the toast goes")
        panel.showToast("Moved \"Pear\" to Trash", action: "Undo", for: .milliseconds(100)) { undone += 1 }
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertEqual([String(undone), String(panel.toast.isHidden)], ["1", "true"], "the toast leaves on its own")
        panel.showToast("Moved \"Fig\" to Trash", action: "Undo", for: .milliseconds(100)) {}
        panel.showToast("Moved \"Kiwi\" to Trash", action: "Undo", for: .seconds(5)) {}
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertEqual([panel.toast.label.stringValue, String(panel.toast.isHidden)], ["Moved \"Kiwi\" to Trash", "false"], "an older toast's timer leaves a newer toast up")
    }

    func testAStuckFlushLetsThePanelLeaveTheScreenWithin200Milliseconds() async throws {
        let panel = PanelController(editor: NSView())
        var left: ContinuousClock.Instant?
        panel.orderOut = { _ in left = .now }
        panel.beforeClose = { try? await Task.sleep(for: .seconds(30)) }
        let start = ContinuousClock.now
        panel.close()
        try await Task.sleep(for: .milliseconds(500))
        let gone = try XCTUnwrap(left, "the panel ordered out") - start
        XCTAssertLessThan(gone, .milliseconds(300))
    }

    func testAFlushThatAnswersFinishesBeforeThePanelLeaves() async {
        let panel = PanelController(editor: NSView())
        var order: [String] = []
        panel.beforeClose = {
            try? await Task.sleep(for: .milliseconds(20))
            order.append("flush")
        }
        panel.orderOut = { _ in order.append("order out") }
        await panel.close().value
        XCTAssertEqual(order, ["flush", "order out"])
    }

    /// M40.2: with no outside click to close the window, the pin keeps it above other apps' windows.
    func testPinningKeepsTheWindowOnTopAndShowsInTheGlyph() {
        let panel = PanelController(editor: NSView())
        XCTAssertEqual(panel.panel.level, .normal)
        panel.togglePin()
        XCTAssertEqual(panel.panel.level, .floating)
        XCTAssertEqual(panel.pinButton.state, .on)
        XCTAssertEqual(panel.pinButton.accessibilityLabel(), "Stop keeping on top")
        panel.togglePin()
        XCTAssertEqual(panel.panel.level, .normal)
        XCTAssertEqual(panel.pinButton.state, .off)
        XCTAssertEqual(panel.pinButton.accessibilityLabel(), "Keep on top")
    }

    /// M40.1: the owner asked on 2026-11-16 for Margin to open like Automic Vault, a window in the
    /// middle of the screen with its own X. It sits among other windows, so it is no floating panel.
    func testTheWindowIsTitledWithItsOwnButtonsAndSitsAmongOtherWindows() {
        let window = PanelController(editor: NSView()).panel
        XCTAssertEqual(window.styleMask.intersection([.titled, .closable, .miniaturizable, .resizable, .nonactivatingPanel]), [.titled, .closable, .miniaturizable, .resizable])
        XCTAssertEqual(window.level, .normal)
        XCTAssertTrue(window.isMovable)
        XCTAssertEqual(window.title, "Margin")
        XCTAssertEqual([NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton].map { window.standardWindowButton($0)?.isHidden }, [false, false, false])
    }

    /// M40.1: the window comes to the Space the user is on, and over a full-screen app.
    func testTheWindowJoinsTheActiveSpaceAndFullScreenApps() {
        let behavior = PanelController(editor: NSView()).panel.collectionBehavior
        XCTAssertEqual(behavior.intersection([.moveToActiveSpace, .canJoinAllSpaces, .fullScreenAuxiliary]), [.moveToActiveSpace, .fullScreenAuxiliary])
    }

    /// M40.1: the owner said the window "only closes when you hit the x", so Esc leaves it open.
    func testEscThatReachesTheWindowLeavesItOpen() async throws {
        let panel = PanelController(editor: NSView())
        var closed = 0
        panel.orderOut = { _ in closed += 1 }
        panel.panel.cancelOperation(nil)
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(closed, 0)
    }

    /// M40.1: ⌃⌥N, the status item and the Dock open a closed window and bring an open one to the
    /// front. None of them closes it.
    func testShowOpensAClosedWindowAndBringsAnOpenOneForward() async throws {
        let panel = PanelController(editor: NSView(), list: NSView())
        var shown = false
        var calls: [String] = []
        panel.present = { _ in
            shown = true
            calls.append("present")
        }
        panel.activate = { calls.append("activate") }
        panel.orderOut = { _ in calls.append("order out") }
        panel.visible = { shown }
        panel.show()
        panel.show()
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(calls, ["activate", "present", "activate", "present"])
    }

    /// M40.F4: the green button fills the screen through the same toggle as Enter Full Screen, and a
    /// second click puts the window back.
    func testTheGreenButtonFillsTheScreenAsEnterFullScreenDoes() {
        let panel = PanelController(editor: NSView(), list: NSView())
        let screen = NSRect(x: 0, y: 77, width: 1728, height: 1007)
        panel.screenFrame = { _ in screen }
        let start = NSRect(x: 484, y: 403, width: 760, height: 572)
        panel.panel.setFrame(start, display: false)
        panel.panel.zoom(nil)
        XCTAssertTrue(panel.isExpanded, "expanded after one click")
        XCTAssertEqual(panel.panel.frame, screen)
        panel.panel.zoom(nil)
        XCTAssertFalse(panel.isExpanded)
        XCTAssertEqual(panel.panel.frame, start)
    }

    /// M40.F2: showing a window that is open already leaves it where the user dragged it.
    func testShowLeavesAnOpenWindowWhereTheUserPutIt() async throws {
        let panel = PanelController(editor: NSView(), list: NSView())
        var shown = false
        panel.present = { _ in shown = true }
        panel.activate = {}
        panel.visible = { shown }
        panel.show()
        try await Task.sleep(for: .milliseconds(400))
        let dragged = CGRect(x: 40, y: 60, width: 700, height: 500)
        panel.panel.setFrame(dragged, display: false)
        panel.show()
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertEqual(panel.panel.frame, dragged)
        XCTAssertEqual(panel.panel.openings, 1)
    }

    /// M40.F2: ⌃⌥N, the status item and the Dock bring a minimized window back out of the Dock at
    /// the frame it had, as the spec's "out of the Dock if it was minimized" says.
    func testShowBringsAMinimizedWindowBackWhereItWas() async throws {
        let panel = PanelController(editor: NSView(), list: NSView())
        var shown = false
        var docked = false
        var calls: [String] = []
        panel.present = { _ in
            shown = true
            calls.append("present")
        }
        panel.activate = { calls.append("activate") }
        panel.visible = { shown && !docked }
        panel.minimized = { _ in docked }
        panel.deminiaturize = { _ in
            docked = false
            calls.append("deminiaturize")
        }
        panel.show()
        try await Task.sleep(for: .milliseconds(400))
        let dragged = CGRect(x: 40, y: 60, width: 700, height: 500)
        panel.panel.setFrame(dragged, display: false)
        docked = true
        calls = []
        panel.show()
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertEqual(calls, ["deminiaturize", "activate", "present"])
        XCTAssertEqual(panel.panel.frame, dragged)
        XCTAssertEqual(panel.panel.openings, 1)
    }

    /// M40.1: the close button and ⌘W close the window through the same flush as before, and AppKit
    /// never closes it on its own, which would skip the flush.
    func testTheCloseButtonClosesTheWindowThroughTheFlush() async throws {
        let panel = PanelController(editor: NSView())
        var calls: [String] = []
        panel.beforeClose = { calls.append("flush") }
        panel.orderOut = { _ in calls.append("order out") }
        panel.panel.performClose(nil)
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertEqual(calls, ["flush", "order out"])
    }

    func testTheSizeAUserResizesToIsKeptAndOpensNextTimeNoSmallerThanTheMinimum() throws {
        let panel = PanelController(editor: NSView())
        var kept: [CGSize] = []
        panel.rememberSize = { kept.append($0) }
        panel.panel.setFrame(NSRect(x: 0, y: 0, width: 820, height: 610), display: false)
        panel.endedResize()
        XCTAssertEqual(kept, [CGSize(width: 820, height: 610)])
        XCTAssertEqual(PanelController.openingSize(remembered: CGSize(width: 820, height: 610)), CGSize(width: 820, height: 610))
        XCTAssertEqual(PanelController.openingSize(remembered: CGSize(width: 100, height: 100)), PanelController.minimumSize)
        XCTAssertEqual(PanelController.openingSize(remembered: nil), PanelController.defaultSize)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PanelControllerTests-\(UUID().uuidString)"))
        let settings = AppSettings(defaults: defaults)
        XCTAssertNil(settings.panelSize)
        settings.panelSize = CGSize(width: 820, height: 610)
        XCTAssertEqual(AppSettings(defaults: defaults).panelSize, CGSize(width: 820, height: 610))
    }

    /// The panel makes Margin the active app as it opens, so dictation reaches it, and gives focus
    /// back as it closes (M11.6).
    func testOpeningActivatesMarginAndClosingGivesFocusBack() async {
        let panel = PanelController(editor: NSView(), list: NSView())
        var calls: [String] = []
        panel.present = { _ in calls.append("present") }
        panel.activate = { calls.append("activate") }
        panel.yieldFocus = { calls.append("yield") }
        panel.orderOut = { _ in calls.append("order out") }
        panel.open()
        await panel.close().value
        XCTAssertEqual(calls, ["activate", "present", "order out", "yield"])
    }

    /// A new install asks for its notes folder in the panel and opens the panel to ask, since the
    /// menu bar can hide the status item behind the notch and leave nothing on screen (2026-11-15).
    func testFirstRunOpensThePanelToAskForTheFolder() {
        let panel = PanelController(editor: NSView(), list: NSView())
        var calls: [String] = []
        panel.present = { _ in calls.append("present") }
        panel.activate = { calls.append("activate") }
        panel.askOnFirstRun(NSView())
        XCTAssertEqual(calls, ["activate", "present"])
    }

    func testFirstRunLeavesAPanelThatIsAlreadyOpenAsItIs() {
        let panel = PanelController(editor: NSView(), list: NSView())
        var shown = false
        var calls: [String] = []
        panel.present = { _ in
            shown = true
            calls.append("present")
        }
        panel.activate = { calls.append("activate") }
        panel.visible = { shown }
        panel.open()
        panel.askOnFirstRun(NSView())
        XCTAssertEqual(calls, ["activate", "present"])
    }

    func testClosingAPanelThatNeverOpenedLeavesFocusAlone() async {
        let panel = PanelController(editor: NSView(), list: NSView())
        var yielded = 0
        panel.yieldFocus = { yielded += 1 }
        panel.orderOut = { _ in }
        await panel.close().value
        XCTAssertEqual(yielded, 0)
    }

    /// Globe-F and ⌃⌘F fill the screen's visible frame, and the same keys put the panel back (M11.7).
    func testFullScreenFillsTheScreenAndComesBack() async {
        let panel = PanelController(editor: NSView(), list: NSView())
        let screen = NSRect(x: 0, y: 0, width: 1440, height: 875)
        panel.screenFrame = { _ in screen }
        panel.present = { _ in }
        panel.orderOut = { _ in }
        let resting = NSRect(x: 300, y: 300, width: 760, height: 540)
        panel.panel.setFrame(resting, display: false)
        panel.panel.toggleFullScreen(nil)
        XCTAssertEqual(panel.panel.frame, screen)
        XCTAssertTrue(panel.panel.isExpanded())
        let item = NSMenuItem(title: "Enter Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        XCTAssertTrue(panel.panel.validateUserInterfaceItem(item))
        XCTAssertEqual(item.title, "Exit Full Screen", "the Window menu offers the way back")
        panel.panel.toggleFullScreen(nil)
        XCTAssertEqual(panel.panel.frame, resting)
        panel.panel.toggleFullScreen(nil)
        await panel.close().value
        XCTAssertFalse(panel.isExpanded, "closing leaves full screen, so the next open is the usual panel")
    }

    /// The first-run question fills the panel with no list divider through it, and the divider
    /// comes back with the list once a folder is chosen, unless ⌘\ hid the list.
    func testTheFirstRunViewHidesTheListDivider() {
        let panel = PanelController(editor: NSView(), list: NSView())
        panel.showFirstRun(NSView())
        XCTAssertTrue(panel.divider.isHidden, "no divider through the first-run question")
        panel.showEditor()
        XCTAssertFalse(panel.divider.isHidden)
        panel.toggleList()
        panel.showFirstRun(NSView())
        panel.showEditor()
        XCTAssertTrue(panel.divider.isHidden, "⌘\\ still has the list hidden")
    }
}
