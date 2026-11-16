import AppKit
import XCTest
@testable import Margin

/// Globe-F and ⌃⌘F sent through `NSApp.sendEvent`, the way a key press arrives (M11.8). The test
/// before this called `toggleFullScreen` itself, so it passed while Globe-F reached nothing.
@MainActor
final class FullScreenKeysTests: XCTestCase {
    private let screen = NSRect(x: 0, y: 0, width: 1440, height: 875)
    private let resting = NSRect(x: 300, y: 300, width: 760, height: 540)

    private func key(_ flags: NSEvent.ModifierFlags, _ letter: String = "f", in window: NSWindow, repeating: Bool = false) throws -> NSEvent {
        try XCTUnwrap(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags, timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: letter, charactersIgnoringModifiers: letter, isARepeat: repeating, keyCode: letter.lowercased() == "g" ? 5 : 3))
    }

    private func openPanel() -> PanelController {
        let panel = PanelController(editor: NSView(), list: NSView())
        let screen = screen
        panel.screenFrame = { _ in screen }
        panel.present = { _ in }
        panel.orderOut = { _ in }
        panel.activate = {}
        panel.yieldFocus = {}
        panel.open(below: nil)
        panel.panel.setFrame(resting, display: false)
        addTeardownBlock { await panel.close().value }
        return panel
    }

    func testGlobeFFillsTheScreenAndPutsThePanelBack() throws {
        let panel = openPanel()
        NSApp.sendEvent(try key(.function, in: panel.panel))
        XCTAssertEqual(panel.panel.frame, screen)
        XCTAssertTrue(panel.isExpanded)
        NSApp.sendEvent(try key(.function, in: panel.panel))
        XCTAssertEqual(panel.panel.frame, resting)
        XCTAssertFalse(panel.isExpanded)
    }

    func testControlCommandFFillsTheScreenAndPutsThePanelBack() throws {
        let panel = openPanel()
        NSApp.sendEvent(try key([.control, .command], in: panel.panel))
        XCTAssertEqual(panel.panel.frame, screen)
        NSApp.sendEvent(try key([.control, .command], in: panel.panel))
        XCTAssertEqual(panel.panel.frame, resting)
    }

    /// ⌘⇧F, which a plain ⌘ chord reaches the way every menu key does.
    func testCommandShiftFFillsTheScreenAndPutsThePanelBack() throws {
        let panel = openPanel()
        NSApp.sendEvent(try key([.command, .shift], "F", in: panel.panel))
        XCTAssertEqual(panel.panel.frame, screen)
        NSApp.sendEvent(try key([.command, .shift], "F", in: panel.panel))
        XCTAssertEqual(panel.panel.frame, resting)
    }

    func testThePanelSaysWhenItFillsTheScreenAndWhenCloseEndsIt() async {
        let panel = openPanel()
        var told: [Bool] = []
        panel.onExpandedChange = { told.append($0) }
        panel.toggleExpanded()
        panel.toggleExpanded()
        panel.toggleExpanded()
        await panel.close().value
        XCTAssertEqual(told, [true, false, true, false])
        panel.open(below: nil)
        await panel.close().value
        XCTAssertEqual(told.count, 4, "closing a panel that was not full says nothing")
    }

    /// The owner's report of 2026-11-06: a panel closed while full came back the size of the screen,
    /// no longer full screen, with the line limit on again.
    func testAPanelClosedWhileFullOpensAtTheSizeItLeft() async {
        let panel = openPanel()
        panel.toggleExpanded()
        await panel.close().value
        panel.open(below: nil)
        XCTAssertEqual(panel.panel.frame.size, resting.size)
        XCTAssertFalse(panel.isExpanded)
    }

    /// A drag while full is not a size to come back to.
    func testADragWhileFullKeepsTheSizeThePanelLeft() async {
        let panel = openPanel()
        var kept: [CGSize] = []
        panel.rememberSize = { kept.append($0) }
        panel.toggleExpanded()
        panel.panel.delegate?.windowDidEndLiveResize?(Notification(name: NSWindow.didEndLiveResizeNotification, object: panel.panel))
        XCTAssertEqual(kept, [])
        await panel.close().value
        panel.open(below: nil)
        XCTAssertEqual(panel.panel.frame.size, resting.size)
    }

    /// The panel takes the key, so the page never types an "f" and the menu never toggles it back.
    func testThePanelConsumesBothKeys() throws {
        let panel = openPanel()
        XCTAssertNil(panel.takeFullScreenKey(try key(.function, in: panel.panel)))
        XCTAssertNil(panel.takeFullScreenKey(try key([.control, .command], in: panel.panel)))
        XCTAssertNil(panel.takeFullScreenKey(try key([.command, .shift], "F", in: panel.panel)))
    }

    func testOtherKeysPassThroughAndLeaveThePanelAlone() throws {
        let panel = openPanel()
        let others: [(NSEvent.ModifierFlags, String)] = [
            ([], "f"), (.command, "f"), (.option, "f"), (.control, "f"), (.shift, "f"),
            ([.control, .command, .shift], "f"), ([.control, .option, .command], "f"), ([.function, .command], "f"), ([.function, .shift], "f"),
            (.function, "g"), ([.control, .command], "g"),
        ]
        for (flags, letter) in others {
            let event = try key(flags, letter, in: panel.panel)
            XCTAssertTrue(panel.takeFullScreenKey(event) === event, "\(letter) with \(flags.rawValue) is not ours")
        }
        XCTAssertEqual(panel.panel.frame, resting)
    }

    func testHoldingTheKeyTogglesOnce() throws {
        let panel = openPanel()
        NSApp.sendEvent(try key(.function, in: panel.panel))
        XCTAssertNil(panel.takeFullScreenKey(try key(.function, in: panel.panel, repeating: true)), "a repeat is still ours, so the page types nothing")
        XCTAssertEqual(panel.panel.frame, screen, "one repeat does not flip it back")
    }

    func testAKeyInAnotherWindowLeavesThePanelAlone() throws {
        let panel = openPanel()
        let settings = NSWindow(contentRect: resting, styleMask: [.titled], backing: .buffered, defer: false)
        settings.isReleasedWhenClosed = false
        let event = try key(.function, in: settings)
        XCTAssertTrue(panel.takeFullScreenKey(event) === event)
        XCTAssertEqual(panel.panel.frame, resting)
    }

    func testAClosedPanelStopsListening() async throws {
        let panel = openPanel()
        await panel.close().value
        let closed = panel.panel.frame
        NSApp.sendEvent(try key(.function, in: panel.panel))
        XCTAssertEqual(panel.panel.frame, closed)
        XCTAssertFalse(panel.isExpanded)
    }

    /// The hidden Globe-F item, for a press AppKit matches in the menu before any monitor runs.
    func testTheMenuFiresOnGlobeF() throws {
        let panel = PanelController(editor: NSView(), list: NSView())
        var fired = 0
        panel.panel.onToggleFullScreen = { fired += 1 }
        let main = MainMenu.make()
        let window = try XCTUnwrap(main.items.first { $0.submenu?.title == "Window" }?.submenu)
        let item = try XCTUnwrap(window.items.first { $0.keyEquivalent == "f" && $0.keyEquivalentModifierMask == .function })
        XCTAssertEqual(item.action, #selector(NSWindow.toggleFullScreen(_:)))
        XCTAssertTrue(item.isHidden)
        XCTAssertTrue(item.allowsKeyEquivalentWhenHidden)
        item.target = panel.panel
        XCTAssertTrue(main.performKeyEquivalent(with: try key(.function, in: panel.panel)))
        XCTAssertEqual(fired, 1)
    }

    /// The hidden ⌘⇧F item, for a press that reaches the menu before any monitor runs.
    func testTheMenuFiresOnCommandShiftF() throws {
        let panel = PanelController(editor: NSView(), list: NSView())
        var fired = 0
        panel.panel.onToggleFullScreen = { fired += 1 }
        let main = MainMenu.make()
        let window = try XCTUnwrap(main.items.first { $0.submenu?.title == "Window" }?.submenu)
        let item = try XCTUnwrap(window.items.first { $0.keyEquivalent == "f" && $0.keyEquivalentModifierMask == [.command, .shift] })
        XCTAssertEqual(item.action, #selector(NSWindow.toggleFullScreen(_:)))
        XCTAssertTrue(item.isHidden)
        item.target = panel.panel
        XCTAssertTrue(main.performKeyEquivalent(with: try key([.command, .shift], in: panel.panel)))
        XCTAssertEqual(fired, 1)
    }

    /// The Window menu cannot be seen in a menu bar app, so the note menu is the one you can click.
    func testTheNoteMenuTogglesFullScreenAndNamesTheWayBack() async throws {
        let panel = openPanel()
        let item = panel.editorHeader.fullScreenItem
        XCTAssertEqual(item.title, "Enter Full Screen")
        panel.toggleExpanded()
        XCTAssertEqual(item.title, "Exit Full Screen")
        panel.toggleExpanded()
        XCTAssertEqual(item.title, "Enter Full Screen")
        panel.toggleExpanded()
        await panel.close().value
        XCTAssertEqual(item.title, "Enter Full Screen", "closing leaves full screen")
    }
}
