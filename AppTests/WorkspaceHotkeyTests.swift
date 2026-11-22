import AppKit
import KeyboardShortcuts
import SwiftUI
import XCTest
@testable import Margin

/// M34.4: a hotkey per workspace, kept with the workspace, refused when another hotkey has it, and
/// switching on a press.
@MainActor
final class WorkspaceHotkeyTests: XCTestCase {
    private var base: URL!
    private var file: URL { base.appendingPathComponent("Support/workspaces.json") }
    private let one = KeyboardShortcuts.Shortcut(.one, modifiers: [.control, .option])
    private let two = KeyboardShortcuts.Shortcut(.two, modifiers: [.control, .option])
    private let panel = KeyboardShortcuts.Shortcut(.n, modifiers: [.control, .option])

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("WorkspaceHotkeyTests-\(UUID().uuidString)")
        for name in ["Notes", "Work"] {
            try FileManager.default.createDirectory(at: base.appendingPathComponent(name), withIntermediateDirectories: true)
        }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func folder(_ name: String) -> URL { base.appendingPathComponent(name) }
    private func path(_ name: String) -> String { WorkspaceStore.path(of: folder(name)) }

    private func store() -> WorkspaceStore {
        let store = WorkspaceStore(file: file)
        store.opened(folder("Work"))
        store.opened(folder("Notes"))
        return store
    }

    func testEachWorkspaceKeepsItsOwnHotkeyInTheFile() {
        let store = store()
        XCTAssertNil(store.setHotkey(one, for: path("Notes"), panel: panel))
        XCTAssertNil(store.setHotkey(two, for: path("Work"), panel: panel))
        XCTAssertEqual(WorkspaceStore(file: file).rows(current: nil).map(\.hotkey), [one, two])
        XCTAssertNil(store.setHotkey(nil, for: path("Notes"), panel: panel))
        XCTAssertEqual(WorkspaceStore(file: file).rows(current: nil).map(\.hotkey), [nil, two])
    }

    func testAHotkeyAnotherHotkeyHasIsRefused() {
        let store = store()
        XCTAssertEqual(store.setHotkey(panel, for: path("Notes"), panel: panel), "⌃⌥N already shows or hides Margin.")
        XCTAssertNil(store.setHotkey(one, for: path("Work"), panel: panel))
        XCTAssertEqual(store.setHotkey(one, for: path("Notes"), panel: panel), "⌃⌥1 already opens Work.")
        XCTAssertNil(store.setHotkey(one, for: path("Work"), panel: panel), "a workspace may keep its own hotkey")
        XCTAssertEqual(store.rows(current: nil).map(\.hotkey), [nil, one])
    }

    func testThePanelsHotkeyIsRefusedWhenAWorkspaceHasIt() {
        let store = store()
        XCTAssertNil(store.setHotkey(one, for: path("Work"), panel: panel))
        XCTAssertEqual(store.panelRefusal(one), "⌃⌥1 already opens Work.")
        XCTAssertNil(store.panelRefusal(panel))
        XCTAssertNil(store.panelRefusal(nil))
    }

    func testAPressSwitchesToItsWorkspaceAndAChangedListListensAgain() async throws {
        var streams: [KeyboardShortcuts.Shortcut: AsyncStream<KeyboardShortcuts.EventType>.Continuation] = [:]
        var switched: [String] = []
        let hotkeys = WorkspaceHotkeys(events: { shortcut in
            AsyncStream { streams[shortcut] = $0 }
        }, action: { switched.append($0) })
        hotkeys.listen(to: [
            WorkspaceRow(path: "/Users/someone/Notes", name: "Notes", missing: false, current: true, hotkey: one),
            WorkspaceRow(path: "/Users/someone/Work", name: "Work", missing: false, current: false, hotkey: two),
            WorkspaceRow(path: "/Users/someone/Plain", name: "Plain", missing: false, current: false),
        ])
        XCTAssertEqual(Set(streams.keys), [one, two])
        streams[two]?.yield(.keyDown)
        streams[two]?.yield(.keyUp)
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(switched, ["/Users/someone/Work"])
        hotkeys.listen(to: [WorkspaceRow(path: "/Users/someone/Notes", name: "Notes", missing: false, current: true, hotkey: one)])
        streams[two]?.yield(.keyDown)
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(switched, ["/Users/someone/Work"], "a hotkey taken off no longer switches")
    }

    func testSettingsSendsAHotkeyAndShowsWhyOneWasRefused() {
        let settings = SettingsModel()
        settings.show(workspaces: [WorkspaceRow(path: "/Users/someone/Notes", name: "Notes", missing: false, current: true)])
        var sent: [String] = []
        settings.onWorkspaceHotkeyChange = { path, shortcut in
            sent.append("\(path)=\(shortcut?.description ?? "none")")
            return shortcut == self.panel ? "⌃⌥N already shows or hides Margin." : nil
        }
        settings.setWorkspaceHotkey(panel, for: "/Users/someone/Notes")
        XCTAssertEqual(settings.workspaceHotkeyProblem, "⌃⌥N already shows or hides Margin.")
        settings.setWorkspaceHotkey(one, for: "/Users/someone/Notes")
        XCTAssertNil(settings.workspaceHotkeyProblem)
        XCTAssertEqual(sent, ["/Users/someone/Notes=⌃⌥N", "/Users/someone/Notes=⌃⌥1"])
    }

    /// Draws Shortcuts with two workspace hotkeys and a refusal into build/settings-look/. Runs only
    /// with SETTINGS_LOOK=1, and never puts a window on screen.
    func testShortcutsWithWorkspacesLook() throws {
        guard ProcessInfo.processInfo.environment["SETTINGS_LOOK"] == "1" else { throw XCTSkip("the look runs by hand") }
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        let out = repo.appendingPathComponent("build/settings-look")
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        for (name, appearance) in [("light", NSAppearance.Name.aqua), ("dark", .darkAqua)] {
            let settings = SettingsModel()
            settings.show(workspaces: [
                WorkspaceRow(path: "/Users/someone/Documents/Margin", name: "Margin", missing: false, current: true, hotkey: one),
                WorkspaceRow(path: "/Users/someone/Work/Notes", name: "Work", missing: false, current: false, hotkey: two),
                WorkspaceRow(path: "/Volumes/Stick/Notes", name: "Stick", missing: true, current: false),
            ])
            settings.onWorkspaceHotkeyChange = { _, _ in "⌃⌥N already shows or hides Margin." }
            settings.setWorkspaceHotkey(panel, for: "/Volumes/Stick/Notes")
            let hosting = NSHostingView(rootView: ShortcutsPane(model: settings).frame(width: 640))
            let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 640, height: 560), styleMask: [.titled], backing: .buffered, defer: false)
            window.appearance = NSAppearance(named: appearance)
            window.contentView = hosting
            hosting.layoutSubtreeIfNeeded()
            hosting.wantsLayer = true
            var background = NSColor.windowBackgroundColor.cgColor
            NSAppearance(named: appearance)?.performAsCurrentDrawingAppearance { background = NSColor.windowBackgroundColor.cgColor }
            hosting.layer?.backgroundColor = background
            let rep = try XCTUnwrap(hosting.bitmapImageRepForCachingDisplay(in: hosting.bounds))
            hosting.cacheDisplay(in: hosting.bounds, to: rep)
            try XCTUnwrap(rep.representation(using: .png, properties: [:])).write(to: out.appendingPathComponent("hotkeys-\(name).png"))
        }
    }
}
