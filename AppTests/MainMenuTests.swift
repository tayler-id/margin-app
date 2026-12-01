import AppKit
import WebKit
import XCTest
@testable import Margin

@MainActor
final class MainMenuTests: XCTestCase {
    /// M39.F3: the owner could not find Margin's version. About Margin leads the Margin menu, as in
    /// every Mac app, and shows the version with the commit the build came from.
    func testAboutMarginLeadsTheMarginMenu() throws {
        let app = try XCTUnwrap(MainMenu.make().items.first?.submenu)
        XCTAssertEqual(app.items.prefix(3).map(\.title), ["About Margin", "", "Settings…"])
        XCTAssertEqual(app.items.first?.action, #selector(AppDelegate.showAbout(_:)))
    }

    /// M40.2: the Window menu names a window, and the pin's item says what it does now. M40.F7:
    /// Minimize leads it on ⌘M, as in every Mac app's Window menu.
    func testTheWindowMenuMinimizesClosesAndKeepsTheWindowOnTop() throws {
        let window = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Window" }?.submenu)
        XCTAssertEqual(window.items.prefix(3).map(\.title), ["Minimize", "Close Window", "Keep on Top"])
        XCTAssertEqual(window.items[0].action, #selector(NSWindow.performMiniaturize(_:)))
        XCTAssertEqual(window.items[0].keyEquivalent, "m")
        XCTAssertEqual(window.items[0].keyEquivalentModifierMask, .command)
        XCTAssertEqual(window.items[2].action, #selector(AppDelegate.togglePin(_:)))
        XCTAssertEqual(NativeCommands.all().first { $0.id == "native.togglePin" }?.title, "Keep on Top")
        XCTAssertEqual(NativeCommands.all().first { $0.id == "native.performMiniaturize" }?.defaultKeys, [KeyChord(key: "m", mods: [.cmd])])
    }

    func testAboutShowsTheVersionWithTheCommitInParentheses() {
        let built = AboutPanel.options(info: ["CFBundleShortVersionString": "0.1.7", "CFBundleVersion": "0.1.7", "MarginGitSHA": "796ac49", "MarginReleased": "YES"])
        XCTAssertEqual(built[.applicationVersion] as? String, "0.1.7")
        XCTAssertEqual(built[.version] as? String, "796ac49")
        // Without a commit the parentheses would repeat the version, which is also the build number.
        let unknown = AboutPanel.options(info: ["CFBundleShortVersionString": "0.1.7", "CFBundleVersion": "0.1.7", "MarginGitSHA": "unknown", "MarginReleased": "YES"])
        XCTAssertEqual(unknown[.applicationVersion] as? String, "0.1.7")
        XCTAssertEqual(unknown[.version] as? String, "")
    }

    /// M40.F9: a build that is not a release says so after its commit, inside the same parentheses.
    func testAboutSaysABuildIsNotReleased() {
        let built = AboutPanel.options(info: ["CFBundleShortVersionString": "0.1.10", "CFBundleVersion": "0.1.10", "MarginGitSHA": "796ac49", "MarginReleased": "NO"])
        XCTAssertEqual(built[.applicationVersion] as? String, "0.1.10")
        XCTAssertEqual(built[.version] as? String, "796ac49, not released")
        let unsaid = AboutPanel.options(info: ["CFBundleShortVersionString": "0.1.10", "CFBundleVersion": "0.1.10", "MarginGitSHA": "unknown"])
        XCTAssertEqual(unsaid[.applicationVersion] as? String, "0.1.10")
        XCTAssertEqual(unsaid[.version] as? String, "not released")
    }

    /// ⌘+ and ⌘= make text bigger, ⌘- smaller and ⌘0 resets it, from anywhere in the panel.
    func testTextSizeKeysAreInTheViewMenu() throws {
        let view = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "View" }?.submenu)
        let keyed = { (key: String) in view.items.first { $0.keyEquivalent == key && $0.keyEquivalentModifierMask == .command }?.action }
        XCTAssertEqual(keyed("+"), #selector(AppDelegate.biggerText(_:)))
        XCTAssertEqual(keyed("="), #selector(AppDelegate.biggerText(_:)))
        XCTAssertEqual(keyed("-"), #selector(AppDelegate.smallerText(_:)))
        XCTAssertEqual(keyed("0"), #selector(AppDelegate.actualSizeText(_:)))
        XCTAssertEqual(keyed("/"), #selector(AppDelegate.showShortcuts(_:)))
        // M16.5: ⌘[ and ⌘] go back and forward through the notes opened this session.
        XCTAssertEqual(keyed("["), #selector(AppDelegate.goBack(_:)))
        XCTAssertEqual(keyed("]"), #selector(AppDelegate.goForward(_:)))
    }

    /// An item AppDelegate answers reaches it from wherever focus is. A view or window ahead of the
    /// app delegate in the responder chain that answers the same action would take it, as WKWebView
    /// took goBack: and goForward:, so with the editor focused ⌘[ walked the web view's own empty
    /// history (M16.5).
    func testNoViewInThePanelTakesAnItemMeantForTheAppDelegate() throws {
        let delegate = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        // The menu the app installed at launch, so the delegate's own wiring counts too.
        let items = try XCTUnwrap(NSApp.mainMenu).items.flatMap { $0.submenu?.items ?? [] }
        let ahead: [AnyClass] = [WKWebView.self, NSTextView.self, NSTableView.self, NSSearchField.self, NSPanel.self]
        let taken = items.filter { item in
            guard let action = item.action, AppDelegate.instancesRespond(to: action) else { return false }
            return item.target !== delegate && ahead.contains { $0.instancesRespond(to: action) }
        }
        XCTAssertEqual(taken.map(\.title), [])
    }

    /// ⌥⌘C copies the note as HTML, Share… sends it, Export… saves it, and ⌘P prints it.
    func testCopyShareExportAndPrintAreMenuItems() {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        XCTAssertEqual(items.first { $0.keyEquivalent == "c" && $0.keyEquivalentModifierMask == [.command, .option] }?.action, #selector(AppDelegate.copyAsHTML(_:)))
        XCTAssertEqual(items.first { $0.keyEquivalent == "p" && $0.keyEquivalentModifierMask == .command }?.action, #selector(AppDelegate.printNote(_:)))
        XCTAssertEqual(items.first { $0.title == "Export…" }?.action, #selector(AppDelegate.exportNote(_:)))
        XCTAssertEqual(items.first { $0.title == "Export Notes Folder…" }?.action, #selector(AppDelegate.exportNotesFolder(_:)))
        XCTAssertEqual(items.first { $0.title == "Export Listed Notes…" }?.action, #selector(AppDelegate.exportListedNotes(_:)))
        XCTAssertEqual(items.first { $0.title == "Export Diagram…" }?.action, #selector(AppDelegate.exportDiagram(_:)))
        // Export Diagram… sits right under Export…, and has no key, then Export Notes Folder… (M24.28) and Export Listed Notes… (M24.32).
        let note = MainMenu.make().items.compactMap(\.submenu).first { menu in menu.items.contains { $0.title == "Export…" } }
        let titles = note?.items.map(\.title) ?? []
        XCTAssertEqual(titles.firstIndex(of: "Export…").map { Array(titles[$0...].prefix(5)) }, ["Export…", "Export Diagram…", "Export Notes Folder…", "Export Listed Notes…", "Print…"])
        XCTAssertEqual(items.first { $0.title == "Export Diagram…" }?.keyEquivalent, "")
        XCTAssertEqual(items.first { $0.title == "Share…" }?.action, #selector(AppDelegate.shareNote(_:)))
        XCTAssertEqual(items.first { $0.title == "Copy as Markdown" }?.action, #selector(AppDelegate.copyAsMarkdown(_:)))
        XCTAssertEqual(items.first { $0.title == "Copy as Plain Text" }?.action, #selector(AppDelegate.copyAsPlainText(_:)))
        XCTAssertEqual(items.first { $0.title == "Note Health" }?.action, #selector(AppDelegate.showNoteHealth(_:)))
    }

    /// ⌥⇧⌘V sends `pasteAsPlainText:`, which the editor's web view and the search field's editor
    /// answer. WebKit hands the page's paste handler plain text alone for it, so no HTML converts.
    func testPasteAndMatchStyleSendsPasteAsPlainText() throws {
        let edit = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Edit" }?.submenu)
        let item = try XCTUnwrap(edit.items.first { $0.title == "Paste and Match Style" })
        XCTAssertEqual(NativeCommands.chord(item), KeyChord(key: "v", mods: [.alt, .shift, .cmd]))
        let action = try XCTUnwrap(item.action)
        XCTAssertEqual(action, NSSelectorFromString("pasteAsPlainText:"))
        XCTAssertTrue(WKWebView().responds(to: action), "the editor's web view answers \(action)")
        XCTAssertTrue(NSTextView().responds(to: action), "the search field's editor answers \(action)")
    }

    /// M39.3: Margin Help sits in a Help menu, so the palette lists it as a native command.
    func testMarginHelpIsAMenuItemThePaletteLists() throws {
        let help = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Help" }?.submenu)
        let item = try XCTUnwrap(help.items.first { $0.title == "Margin Help" })
        XCTAssertEqual(item.action, #selector(AppDelegate.showHelp(_:)))
        XCTAssertEqual(NativeCommands.all().filter { $0.title == "Margin Help" }.map(\.id), ["native.showHelp"])
    }

    /// M39.4: Open Schema Settings sits in the app menu under Settings…, so the palette lists it.
    func testOpenSchemaSettingsIsAMenuItemThePaletteLists() throws {
        let app = try XCTUnwrap(MainMenu.make().items.first?.submenu)
        XCTAssertEqual(app.items.map(\.title), ["About Margin", "", "Settings…", "Add Workspace…", "Check for Updates…", "Open Schema Settings", "", "Quit Margin"])
        XCTAssertEqual(app.items[3].action, #selector(AppDelegate.addWorkspace(_:)))
        XCTAssertEqual(app.items[4].action, #selector(AppDelegate.checkForUpdates(_:)))
        XCTAssertEqual(app.items[5].action, #selector(AppDelegate.openSchemaSettings(_:)))
        XCTAssertEqual(NativeCommands.all().filter { $0.title == "Open Schema Settings" }.map(\.id), ["native.openSchemaSettings"])
        XCTAssertEqual(NativeCommands.all().filter { $0.title == "Add Workspace…" }.map(\.id), ["native.addWorkspace"], "M34.3: the palette lists Add Workspace…")
    }

    /// ⌘, opens Settings from the app menu.
    func testCommandCommaOpensSettings() throws {
        let app = try XCTUnwrap(MainMenu.make().items.first?.submenu)
        let item = try XCTUnwrap(app.items.first { $0.keyEquivalent == "," && $0.keyEquivalentModifierMask == .command })
        XCTAssertEqual(item.title, "Settings…")
        XCTAssertEqual(item.action, #selector(AppDelegate.showSettings(_:)))
    }

    /// ⌃⌘F is Enter Full Screen in the Window menu (M11.7).
    func testControlCommandFIsEnterFullScreen() throws {
        let window = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Window" }?.submenu)
        let item = try XCTUnwrap(window.items.first { $0.keyEquivalent == "f" && $0.keyEquivalentModifierMask == [.control, .command] })
        XCTAssertEqual(item.title, "Enter Full Screen")
        XCTAssertEqual(item.action, #selector(NSWindow.toggleFullScreen(_:)))
    }

    /// ⌘⇧M switches hidden syntax (U15).
    func testCommandShiftMIsHideMarkdownSyntaxInTheViewMenu() throws {
        let view = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "View" }?.submenu)
        let item = try XCTUnwrap(view.items.first { $0.keyEquivalent == "m" && $0.keyEquivalentModifierMask == [.command, .shift] })
        XCTAssertEqual(item.title, "Hide Markdown Syntax")
        XCTAssertEqual(item.action, #selector(AppDelegate.toggleHideSyntax(_:)))
    }

    /// M33.1: Edit Without Marks sits under Hide Markdown Syntax, with no key of its own.
    func testEditWithoutMarksFollowsHideMarkdownSyntaxInTheViewMenu() throws {
        let view = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "View" }?.submenu)
        let hide = try XCTUnwrap(view.items.firstIndex { $0.action == #selector(AppDelegate.toggleHideSyntax(_:)) })
        let item = view.items[hide + 1]
        XCTAssertEqual([item.title, item.keyEquivalent], ["Edit Without Marks", ""])
        XCTAssertEqual(item.action, #selector(AppDelegate.toggleEditWithoutMarks(_:)))
    }

    /// ⌘W closes the panel and ⌃⌘P pins it.
    func testCloseAndPinKeysAreInTheWindowMenu() throws {
        let window = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Window" }?.submenu)
        XCTAssertEqual(window.items.first { $0.keyEquivalent == "w" && $0.keyEquivalentModifierMask == .command }?.action, #selector(AppDelegate.closePanel(_:)))
        XCTAssertEqual(window.items.first { $0.keyEquivalent == "p" && $0.keyEquivalentModifierMask == [.control, .command] }?.action, #selector(AppDelegate.togglePin(_:)))
    }
}
