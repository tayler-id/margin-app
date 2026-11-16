import AppKit
import SwiftUI
import XCTest
@testable import Margin

@MainActor
final class SettingsWindowTests: XCTestCase {
    func testTheFolderPathWritesTheHomeFolderAsATilde() {
        let model = SettingsModel()
        model.folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Documents/Margin", isDirectory: true)
        XCTAssertEqual(model.folderPath, "~/Documents/Margin")
        model.folder = URL(fileURLWithPath: "/Volumes/Stick/Notes", isDirectory: true)
        XCTAssertEqual(model.folderPath, "/Volumes/Stick/Notes")
    }

    /// M14.13: the Math section names the definitions note or None, says why a choice was refused, and Clear tells native.
    func testTheDefinitionsNoteShowsItsPathAndClears() {
        let model = SettingsModel()
        XCTAssertEqual(model.definitionsLabel, "None")
        model.show(calcDefinitions: "Shared/Values.md", problem: nil)
        XCTAssertEqual(model.definitionsLabel, "Shared/Values.md")
        model.show(calcDefinitions: "Shared/Values.md", problem: "Choose a note inside the notes folder.")
        XCTAssertEqual(model.definitionsProblem, "Choose a note inside the notes folder.")
        var cleared = 0
        model.onClearDefinitions = { cleared += 1 }
        model.clearDefinitions()
        XCTAssertEqual(cleared, 1)
        XCTAssertEqual(model.definitionsLabel, "None")
        XCTAssertNil(model.definitionsProblem)
    }

    /// SPEC "Commands": a broken keybindings.json says why in Settings, and a good one clears it.
    func testSettingsShowsWhyTheShortcutsFileWasNotUsed() {
        let model = SettingsModel()
        let none = ResolvedKeys(commands: [], conflicts: [], textSystem: [])
        model.show(shortcuts: none, problem: "keybindings.json is not valid JSON.")
        XCTAssertEqual(model.shortcutsProblem, "keybindings.json is not valid JSON.")
        model.show(shortcuts: none, problem: nil)
        XCTAssertNil(model.shortcutsProblem)
    }

    /// U19: Show in Finder opens the notes folder, and does nothing before one is chosen.
    func testShowInFinderOpensTheNotesFolder() {
        let model = SettingsModel()
        var opened: [URL] = []
        model.openInFinder = { opened.append($0) }
        model.showFolder()
        XCTAssertEqual(opened, [], "no folder yet")
        let folder = URL(fileURLWithPath: "/Volumes/Stick/Notes", isDirectory: true)
        model.folder = folder
        model.showFolder()
        XCTAssertEqual(opened, [folder])
    }

    /// U19: nothing in Settings draws the accent color. Controls draw it only in a key window, and
    /// this one claims to be key without ever going on screen. Every switch and checkbox is on,
    /// since an off control has nothing to tint.
    func testNoSwitchOrCheckboxDrawsTheAccentColor() throws {
        let model = SettingsModel()
        model.show(editor: EditorSettings(profile: .github, fontFamily: .serif, fontSize: 16, maxLineWidth: 64, lineNumbers: true, spellCheck: true, remoteImages: true, hideSyntax: true))
        model.show(attachmentsFolder: "attachments", extraExtensions: ["txt", "markdown", "mdown", "text"])
        model.show(launchAtLogin: true)
        for name in [NSAppearance.Name.aqua, .darkAqua] {
            let hosting = NSHostingView(rootView: SettingsView(model: model))
            let window = ClaimsToBeKeyWindow(contentRect: NSRect(x: 0, y: 0, width: 480, height: 800), styleMask: [.borderless], backing: .buffered, defer: false)
            window.appearance = NSAppearance(named: name)
            window.contentView = hosting
            hosting.layoutSubtreeIfNeeded()
            let boxes = hosting.descendants.compactMap { $0 as? NSButton }.filter { String(describing: type(of: $0)).contains("FocusRing") }
            XCTAssertGreaterThan(boxes.count, 0, "Settings has checkboxes to check")
            XCTAssertEqual(Set(boxes.map(\.contentTintColor)), [.labelColor], "each checkbox is tinted labelColor")
            XCTAssertGreaterThan(hosting.descendants.filter { $0 is NSSwitch }.count, 0, "Settings has switches to check")
            let rep = try XCTUnwrap(hosting.bitmapImageRepForCachingDisplay(in: hosting.bounds))
            hosting.cacheDisplay(in: hosting.bounds, to: rep)
            var saturated = 0
            for y in 0..<rep.pixelsHigh {
                for x in 0..<rep.pixelsWide {
                    guard let color = rep.colorAt(x: x, y: y)?.usingColorSpace(.sRGB), color.alphaComponent > 0.5 else { continue }
                    if color.saturationComponent > 0.35, color.brightnessComponent > 0.3 { saturated += 1 }
                }
            }
            XCTAssertEqual(saturated, 0, "saturated pixels in \(name.rawValue)")
        }
    }

    /// M33.1: the switch under hidden syntax changes Edit Without Marks in the window and tells native once.
    func testTheEditWithoutMarksSwitchChangesTheSettingAndTellsNative() {
        let model = SettingsModel()
        var told: [AppSettings.EditorSetting] = []
        model.onEditorChange = { told.append($0) }
        model.show(editor: EditorSettings(profile: .github, fontFamily: .serif, fontSize: 16, maxLineWidth: nil, lineNumbers: true, spellCheck: false, remoteImages: false, hideSyntax: true))
        model.change(.editWithoutMarks(true))
        XCTAssertEqual([model.editor.editWithoutMarks], [true])
        XCTAssertEqual(told, [.editWithoutMarks(true)])
    }

    /// Settings shows the stored editor settings, and each change reaches native once.
    func testEachEditorChangeReachesNativeOnce() {
        let model = SettingsModel()
        var told: [AppSettings.EditorSetting] = []
        model.onEditorChange = { told.append($0) }
        let stored = EditorSettings(profile: .github, fontFamily: .serif, fontSize: 16, maxLineWidth: nil, lineNumbers: true, spellCheck: false, remoteImages: false, hideSyntax: true)
        model.show(editor: stored)
        XCTAssertEqual(model.editor, stored)
        XCTAssertTrue(told.isEmpty, "filling the window tells native nothing")
        model.change(.maxLineWidth(64))
        model.change(.spellCheck(true))
        model.change(.hideSyntax(false))
        model.change(.sqlDialect(.postgresql14))
        model.change(.focusMode(true))
        model.change(.typewriter(true))
        model.change(.lineHeight(9))
        model.change(.paragraphSpacing(5))
        XCTAssertEqual([model.editor.lineHeight, model.editor.paragraphSpacing], [2.0, 1.5], "the window shows what native will keep")
        XCTAssertEqual(model.editor.focusMode, true)
        XCTAssertEqual(model.editor.typewriter, true)
        XCTAssertEqual(model.editor.maxLineWidth, 64)
        XCTAssertEqual(model.editor.spellCheck, true)
        XCTAssertEqual(model.editor.hideSyntax, false)
        XCTAssertEqual(model.editor.sqlDialect, .postgresql14)
        XCTAssertEqual(told, [.maxLineWidth(64), .spellCheck(true), .hideSyntax(false), .sqlDialect(.postgresql14), .focusMode(true), .typewriter(true), .lineHeight(2.0), .paragraphSpacing(1.5)])
    }

    /// A file change reaches native once, and a name that cannot be a folder says why instead.
    func testFileChangesReachNativeAndABadFolderNameSaysWhy() {
        let model = SettingsModel()
        var told: [AppSettings.FileSetting] = []
        model.onFileChange = { told.append($0) }
        model.show(attachmentsFolder: "attachments", extraExtensions: ["txt"])
        XCTAssertEqual(model.extraExtensions, ["txt"])
        XCTAssertTrue(told.isEmpty, "filling the window tells native nothing")
        model.change(.extraExtension("mdx", true))
        XCTAssertEqual(model.extraExtensions, ["txt", "mdx"])
        model.submit(attachmentsFolder: " images ")
        XCTAssertEqual(model.attachmentsFolder, "images")
        XCTAssertNil(model.attachmentsProblem)
        model.submit(attachmentsFolder: "images")
        model.submit(attachmentsFolder: "a/b")
        XCTAssertEqual(model.attachmentsFolder, "images", "a bad name changes nothing")
        XCTAssertEqual(model.attachmentsProblem, "A folder name can't be empty, start with a dot, or hold / or :.")
        XCTAssertEqual(told, [.extraExtension("mdx", true), .attachmentsFolder("images")])
    }

    /// M24.33: a changed header or footer reaches native once, and filling the window tells it nothing.
    func testThePDFHeaderAndFooterReachNativeOnceEachTimeTheyChange() {
        let model = SettingsModel()
        var told: [(String, String)] = []
        model.onPageMarksChange = { told.append(($0, $1)) }
        model.show(pdfHeader: "${title}", footer: "")
        XCTAssertTrue(told.isEmpty, "filling the window tells native nothing")
        model.submit(pdfHeader: "${title}")
        XCTAssertTrue(told.isEmpty, "the same header tells native nothing")
        model.submit(pdfFooter: "${pageNo} / ${pageCount}")
        model.submit(pdfHeader: "${title} - ${author}")
        XCTAssertEqual(told.map { [$0.0, $0.1] }, [["${title}", "${pageNo} / ${pageCount}"], ["${title} - ${author}", "${pageNo} / ${pageCount}"]])
        XCTAssertEqual(model.pdfHeader, "${title} - ${author}")
        XCTAssertEqual(model.pdfFooter, "${pageNo} / ${pageCount}")
    }

    /// M24.331: the cover switch reaches native once each time it changes.
    func testTheCoverSwitchReachesNativeOnceEachTimeItChanges() {
        let model = SettingsModel()
        var told: [Bool] = []
        model.onPDFCoverChange = { told.append($0) }
        model.show(pdfCover: true)
        XCTAssertTrue(model.pdfCover)
        model.setPDFCover(true)
        model.setPDFCover(false)
        model.setPDFCover(false)
        XCTAssertEqual(told, [false])
        XCTAssertFalse(model.pdfCover)
    }

    /// M24.371: the picker lists the folder's themes after Margin's own, and a choice reaches native.
    func testThePickerListsTheFoldersThemesAndAChoiceReachesNative() {
        let model = SettingsModel()
        var editorTold: [AppSettings.EditorSetting] = []
        var ownTold: [String?] = []
        model.onEditorChange = { editorTold.append($0) }
        model.onOwnThemeChange = { ownTold.append($0) }
        model.show(ownThemes: ["Night"], chosen: nil)
        XCTAssertEqual(model.themeChoices, [.builtIn(.standard), .builtIn(.sepia), .own("Night")])
        XCTAssertEqual(model.themeChoices.map(\.title), ["Standard", "Sepia", "Night"])
        XCTAssertEqual(model.themeChoice, .builtIn(.standard))
        model.setThemeChoice(.own("Night"))
        XCTAssertEqual(model.themeChoice, .own("Night"))
        model.setThemeChoice(.builtIn(.sepia))
        XCTAssertEqual(model.themeChoice, .builtIn(.sepia))
        XCTAssertEqual(ownTold, ["Night", nil])
        XCTAssertEqual(editorTold, [.theme(.sepia)])
        model.show(ownThemes: [], chosen: "Gone")
        XCTAssertEqual(model.themeChoices.last, .own("Gone"), "a chosen theme the folder no longer has stays in the list")
    }

    /// M24.37: the theme reaches native, under the names the picker shows.
    func testTheThemeReachesNative() {
        let model = SettingsModel()
        var told: [AppSettings.EditorSetting] = []
        model.onEditorChange = { told.append($0) }
        model.change(.theme(.sepia))
        XCTAssertEqual(model.editor.theme, .sepia)
        XCTAssertEqual(told, [.theme(.sepia)])
        XCTAssertEqual(Theme.allCases.map(\.title), ["Standard", "Sepia"])
    }

    /// M24.351: the text direction reaches native, under the names the picker shows.
    func testTheTextDirectionReachesNative() {
        let model = SettingsModel()
        var told: [AppSettings.EditorSetting] = []
        model.onEditorChange = { told.append($0) }
        model.change(.textDirection(.rtl))
        XCTAssertEqual(model.editor.textDirection, .rtl)
        XCTAssertEqual(told, [.textDirection(.rtl)])
        XCTAssertEqual(TextDirection.allCases.map(\.title), ["Automatic", "Left to right", "Right to left"])
    }

    /// M24.332: the picker lists the folder's templates and a new choice reaches native once.
    func testTheTemplatePickerListsTheTemplatesAndAChoiceReachesNativeOnce() {
        let model = SettingsModel()
        var told: [String] = []
        model.onPDFTemplateChange = { told.append($0) }
        model.show(templates: ["Standard", "Serif", "Letter"], chosen: "Letter")
        XCTAssertEqual(model.templates, ["Standard", "Serif", "Letter"])
        XCTAssertEqual(model.pdfTemplate, "Letter")
        model.setPDFTemplate("Letter")
        model.setPDFTemplate("Serif")
        XCTAssertEqual(told, ["Serif"])
        XCTAssertEqual(model.pdfTemplate, "Serif")
        model.show(templates: ["Standard", "Serif"], chosen: "Gone")
        XCTAssertEqual(model.templates, ["Standard", "Serif", "Gone"], "a chosen template the folder no longer has stays in the list")
    }

    /// The page's HTML carries the CSP that allows remote images or not, and reloading the page
    /// switches it.
    func testReloadingThePageSwitchesItsRemoteImagePolicy() throws {
        let host = EditorHost(webRoot: FileManager.default.temporaryDirectory)
        let page = URL(fileURLWithPath: "/app/index.html")
        XCTAssertTrue(try XCTUnwrap(host.scheme.headers(for: page, length: 1)["Content-Security-Policy"]).contains(" https:"))
        host.reload(remoteImages: false)
        XCTAssertFalse(try XCTUnwrap(host.scheme.headers(for: page, length: 1)["Content-Security-Policy"]).contains("https:"))
        host.reload(remoteImages: true)
        XCTAssertTrue(try XCTUnwrap(host.scheme.headers(for: page, length: 1)["Content-Security-Policy"]).contains(" https:"))
    }

    /// The window is built once and stays hidden until ⌘, shows it.
    func testTheWindowIsCalledSettingsAndHoldsTheSwiftUIView() {
        let settings = SettingsWindow(model: SettingsModel())
        XCTAssertEqual(settings.window.title, "Settings")
        XCTAssertEqual(settings.window.identifier?.rawValue, "Settings")
        XCTAssertTrue(settings.window.contentViewController is NSHostingController<SettingsView>)
        XCTAssertFalse(settings.window.isVisible)
        XCTAssertFalse(settings.window.isReleasedWhenClosed, "closing keeps the window for the next ⌘,")
    }

    /// The row of pane names fits inside the window, so no pane's name is cut off at an edge.
    func testThePaneRowFitsInsideTheWindow() throws {
        let settings = SettingsWindow(model: SettingsModel())
        let content = try XCTUnwrap(settings.window.contentView)
        settings.window.setContentSize(content.fittingSize)
        content.layoutSubtreeIfNeeded()
        XCTAssertGreaterThanOrEqual(content.bounds.width, 480, "the window has its own width before the row is measured")
        let row = try XCTUnwrap(content.descendants.compactMap { $0 as? NSSegmentedControl }.first, "Settings has its pane row")
        XCTAssertEqual(row.segmentCount, 7)
        let frame = row.convert(row.bounds, to: content)
        XCTAssertEqual([frame.minX >= 0, frame.maxX <= content.bounds.width], [true, true], "the row spans \(frame.minX) to \(frame.maxX) in a window \(content.bounds.width) wide")
    }

    /// General, the longest pane, fits a 13 inch MacBook's screen, and scrolls to its last section,
    /// as Shortcuts and Menus do.
    func testTheGeneralPaneFitsASmallScreenAndScrolls() throws {
        let settings = SettingsWindow(model: SettingsModel())
        let content = try XCTUnwrap(settings.window.contentView)
        settings.window.setContentSize(content.fittingSize)
        content.layoutSubtreeIfNeeded()
        XCTAssertLessThanOrEqual(content.bounds.height, 640, "the window is \(content.bounds.height) points tall")
        let scrolls = content.descendants.compactMap { $0 as? NSScrollView }
        let longest = try XCTUnwrap(scrolls.max { ($0.documentView?.frame.height ?? 0) < ($1.documentView?.frame.height ?? 0) }, "General's form scrolls")
        XCTAssertGreaterThan(longest.documentView?.frame.height ?? 0, longest.contentView.bounds.height, "the form holds more than it shows")
    }
}

/// A window AppKit draws as key, which is never ordered on screen.
private final class ClaimsToBeKeyWindow: NSWindow {
    override var isKeyWindow: Bool { true }
    override var isMainWindow: Bool { true }
    @objc var hasKeyAppearance: Bool { true }
    @objc var hasMainAppearance: Bool { true }
}
