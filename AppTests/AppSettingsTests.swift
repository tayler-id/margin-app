import KeyboardShortcuts
import XCTest
@testable import Margin

@MainActor
final class AppSettingsTests: XCTestCase {
    /// A test or make run passes its own notes folder, and whatever it changes in Settings stays in
    /// that run, so the user's settings never move.
    func testARunWithItsOwnFolderNeverWritesTheUsersSettings() {
        // A broken forRun writes the real settings, so the test puts them back whatever happens.
        let saved = ["fontSize", "notesRoot"].map { ($0, UserDefaults.standard.object(forKey: $0)) }
        defer { for (key, value) in saved { UserDefaults.standard.set(value, forKey: key) } }
        let before = UserDefaults.standard.object(forKey: "fontSize") as? Double
        let settings = AppSettings.forRun(isolated: true)
        settings.fontSize = (before ?? 15) + 3
        settings.notesRootPath = "/tmp/not-the-users-folder"
        XCTAssertEqual(settings.fontSize, (before ?? 15) + 3, "the run sees its own change")
        XCTAssertEqual(UserDefaults.standard.object(forKey: "fontSize") as? Double, before)
        XCTAssertNotEqual(UserDefaults.standard.string(forKey: "notesRoot"), "/tmp/not-the-users-folder")
    }

    func testTheHotkeyIsControlOptionNUntilChanged() {
        XCTAssertEqual(AppSettings(defaults: MemorySettings()).hotkey, KeyboardShortcuts.Shortcut(.n, modifiers: [.control, .option]))
    }

    func testAChangedHotkeyIsKeptAndTurningItOffStaysOff() {
        let storage = MemorySettings()
        let space = KeyboardShortcuts.Shortcut(.space, modifiers: [.command, .shift])
        AppSettings(defaults: storage).hotkey = space
        XCTAssertEqual(AppSettings(defaults: storage).hotkey, space)
        AppSettings(defaults: storage).hotkey = nil
        XCTAssertNil(AppSettings(defaults: storage).hotkey, "off stays off rather than returning to ⌃⌥N")
    }

    func testEditorSettingsStartAtTheSpecsDefaults() {
        XCTAssertEqual(AppSettings(defaults: MemorySettings()).editor, EditorSettings(profile: .all, fontFamily: .system, fontSize: 15, maxLineWidth: nil, lineNumbers: false, spellCheck: true, remoteImages: true, hideSyntax: true))
    }

    /// A tag WebKit's Intl reads, with a region override kept as a Unicode extension, and the region's marks.
    func testARegionCarriesItsTagMarksAndZone() throws {
        let berlin = try XCTUnwrap(TimeZone(identifier: "Europe/Berlin"))
        XCTAssertEqual(CalcRegion.of(Locale(identifier: "de_DE"), zone: berlin), CalcRegion(locale: "de-DE", timeZone: "Europe/Berlin", decimal: ",", group: "."))
        XCTAssertEqual(CalcRegion.of(Locale(identifier: "en_US@rg=dezzzz"), zone: berlin).locale, "en-US-u-rg-dezzzz")
    }

    /// M14.22: answers start with notation on and automatic places, and Settings' choices are kept.
    func testTheMathDefaultsStartAtNotationAndAutomaticPlacesAndAreKept() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).editor.calcNotation, true)
        XCTAssertNil(AppSettings(defaults: storage).editor.calcPlaces)
        AppSettings(defaults: storage).apply(.calcNotation(false))
        AppSettings(defaults: storage).apply(.calcPlaces(2))
        XCTAssertEqual(AppSettings(defaults: storage).editor.calcNotation, false)
        XCTAssertEqual(AppSettings(defaults: storage).editor.calcPlaces, 2)
        AppSettings(defaults: storage).apply(.calcPlaces(nil))
        XCTAssertNil(AppSettings(defaults: storage).editor.calcPlaces, "automatic again")
    }

    func testTheDefaultSQLDialectStartsAtTheNewestAndIsKept() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).editor.sqlDialect, .postgresql17)
        AppSettings(defaults: storage).apply(.sqlDialect(.postgresql15))
        XCTAssertEqual(AppSettings(defaults: storage).editor.sqlDialect, .postgresql15)
    }

    /// The raw value is what the page's parseDialect reads, so a note checks SQLite's types.
    func testSQLiteCanBeTheDefaultDialect() {
        let storage = MemorySettings()
        AppSettings(defaults: storage).apply(.sqlDialect(.sqlite))
        XCTAssertEqual(AppSettings(defaults: storage).editor.sqlDialect, .sqlite)
        XCTAssertEqual(SQLDialect.sqlite.rawValue, "sqlite")
        XCTAssertEqual(SQLDialect.allCases.map(\.title), ["PostgreSQL 13", "PostgreSQL 14", "PostgreSQL 15", "PostgreSQL 16", "PostgreSQL 17", "SQLite"])
    }

    func testASavedDialectMarginDoesNotHoldFallsBackToTheNewest() {
        let storage = MemorySettings()
        storage.set("oracle 19", forKey: "sqlDialect")
        XCTAssertEqual(AppSettings(defaults: storage).editor.sqlDialect, .postgresql17)
    }

    /// M17.3: line height keeps to 1.2 through 2.0 and paragraph spacing to 0 through 1.5, each to
    /// two decimal places, so a stepper's 1.7000000000000002 is kept and sent as 1.7.
    func testLineHeightAndParagraphSpacingKeepToTheirLimits() {
        let kept = { (setting: AppSettings.EditorSetting) -> [Double] in
            let storage = MemorySettings()
            AppSettings(defaults: storage).apply(setting)
            let editor = AppSettings(defaults: storage).editor
            return [editor.lineHeight, editor.paragraphSpacing]
        }
        XCTAssertEqual(kept(.lineHeight(9)), [2.0, 0])
        XCTAssertEqual(kept(.lineHeight(0.5)), [1.2, 0])
        XCTAssertEqual(kept(.lineHeight(1.6 + 0.1)), [1.7, 0])
        XCTAssertEqual(kept(.paragraphSpacing(5)), [1.6, 1.5])
        XCTAssertEqual(kept(.paragraphSpacing(-1)), [1.6, 0])
        XCTAssertEqual(kept(.paragraphSpacing(0.25 + 0.5)), [1.6, 0.75])
        // A value stored outside the limits, by hand or by an older build, reads back inside them.
        let stored = MemorySettings()
        stored.set(9.0, forKey: "lineHeight")
        stored.set(-3.0, forKey: "paragraphSpacing")
        let read = AppSettings(defaults: stored).editor
        XCTAssertEqual([read.lineHeight, read.paragraphSpacing], [2.0, 0])
    }

    /// M33.1: Edit Without Marks is off until the user turns it on, and is kept with the other settings.
    func testEditWithoutMarksIsOffUntilTurnedOnAndIsKept() {
        let storage = MemorySettings()
        XCTAssertEqual([AppSettings(defaults: storage).editWithoutMarks, AppSettings(defaults: storage).editor.editWithoutMarks], [false, false])
        AppSettings(defaults: storage).apply(.editWithoutMarks(true))
        XCTAssertEqual([AppSettings(defaults: storage).editWithoutMarks, AppSettings(defaults: storage).editor.editWithoutMarks], [true, true])
    }

    func testEachEditorSettingIsKeptAndALineWidthTurnedOffStaysOff() {
        let storage = MemorySettings()
        for setting: AppSettings.EditorSetting in [.profile(.obsidian), .fontFamily(.serif), .fontSize(17), .maxLineWidth(nil), .lineNumbers(true), .spellCheck(false), .remoteImages(false), .hideSyntax(false), .focusMode(true), .typewriter(true), .lineHeight(1.8), .paragraphSpacing(0.5)] {
            AppSettings(defaults: storage).apply(setting)
        }
        XCTAssertEqual(AppSettings(defaults: storage).editor, EditorSettings(profile: .obsidian, fontFamily: .serif, fontSize: 17, maxLineWidth: nil, lineNumbers: true, spellCheck: false, remoteImages: false, hideSyntax: false, focusMode: true, typewriter: true, lineHeight: 1.8, paragraphSpacing: 0.5))
        AppSettings(defaults: storage).apply(.maxLineWidth(80))
        XCTAssertEqual(AppSettings(defaults: storage).editor.maxLineWidth, 80)
    }

    func testFileSettingsStartAtTheSpecsDefaultsAndEachChangeIsKept() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).attachmentsFolder, "attachments")
        XCTAssertEqual(AppSettings(defaults: storage).extensions, ["md", "markdown", "base"])
        AppSettings(defaults: storage).apply(.extraExtension("txt", true))
        AppSettings(defaults: storage).apply(.extraExtension("mdx", true))
        AppSettings(defaults: storage).apply(.attachmentsFolder("images"))
        XCTAssertEqual(AppSettings(defaults: storage).extensions, ["md", "markdown", "base", "txt", "mdx"])
        XCTAssertEqual(AppSettings(defaults: storage).attachmentsFolder, "images")
        AppSettings(defaults: storage).apply(.extraExtension("txt", false))
        XCTAssertEqual(AppSettings(defaults: storage).extraExtensions, ["mdx"])
        storage.set(["txt", "exe"], forKey: "extraExtensions")
        XCTAssertEqual(AppSettings(defaults: storage).extraExtensions, ["txt"], "only the four Settings offers")
    }

    /// M24.33: both start empty, so a PDF is as it was until the user writes one.
    func testThePDFHeaderAndFooterStartEmptyAndAreKept() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).pdfHeader, "")
        XCTAssertEqual(AppSettings(defaults: storage).pdfFooter, "")
        AppSettings(defaults: storage).pdfHeader = "${title}"
        AppSettings(defaults: storage).pdfFooter = "${pageNo} / ${pageCount}"
        XCTAssertEqual(AppSettings(defaults: storage).pdfHeader, "${title}")
        XCTAssertEqual(AppSettings(defaults: storage).pdfFooter, "${pageNo} / ${pageCount}")
    }

    /// M24.331: PDFs start without a cover until the user turns it on.
    func testTheCoverSettingStartsOffAndIsKept() {
        let storage = MemorySettings()
        XCTAssertFalse(AppSettings(defaults: storage).pdfCover)
        AppSettings(defaults: storage).pdfCover = true
        XCTAssertTrue(AppSettings(defaults: storage).pdfCover)
    }

    /// M24.332: exports use Standard until the user picks another template.
    func testTheTemplateStartsAsStandardAndIsKept() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).pdfTemplate, "Standard")
        AppSettings(defaults: storage).pdfTemplate = "Serif"
        XCTAssertEqual(AppSettings(defaults: storage).pdfTemplate, "Serif")
    }

    /// M24.351: notes run as their letters say until the user picks a direction, and a stored
    /// value Margin does not know reads as Automatic.
    func testTheTextDirectionStartsAutomaticAndReachesThePage() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).textDirection, .auto)
        XCTAssertEqual(AppSettings(defaults: storage).editor.textDirection, .auto)
        AppSettings(defaults: storage).apply(.textDirection(.rtl))
        XCTAssertEqual(AppSettings(defaults: storage).editor.textDirection, .rtl)
        storage.set("sideways", forKey: "textDirection")
        XCTAssertEqual(AppSettings(defaults: storage).textDirection, .auto)
    }

    /// M24.37: Standard until the user picks another, and a stored name Margin does not know reads as Standard.
    func testTheThemeStartsStandardAndReachesThePage() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).theme, .standard)
        XCTAssertEqual(AppSettings(defaults: storage).editor.theme, .standard)
        AppSettings(defaults: storage).apply(.theme(.sepia))
        XCTAssertEqual(AppSettings(defaults: storage).editor.theme, .sepia)
        storage.set("neon", forKey: "theme")
        XCTAssertEqual(AppSettings(defaults: storage).theme, .standard)
    }

    /// M24.371: no folder theme until the user picks one, and picking a built-in one clears it.
    func testTheFoldersThemeStartsNoneAndIsKept() {
        let storage = MemorySettings()
        XCTAssertNil(AppSettings(defaults: storage).ownTheme)
        AppSettings(defaults: storage).ownTheme = "Night"
        XCTAssertEqual(AppSettings(defaults: storage).ownTheme, "Night")
        AppSettings(defaults: storage).ownTheme = nil
        XCTAssertNil(AppSettings(defaults: storage).ownTheme)
    }

    func testAnAttachmentsFolderNameIsOneFolderAtTheTop() {
        XCTAssertEqual(AttachmentsFolder.validated("  images "), "images")
        XCTAssertEqual(AttachmentsFolder.validated("Pasted images"), "Pasted images")
        for bad in ["", "   ", ".images", "a/b", "a:b", ".."] {
            XCTAssertNil(AttachmentsFolder.validated(bad), bad)
        }
    }

    func testSettingsInMemoryKeepEachValueForTheRun() {
        let storage = MemorySettings()
        AppSettings(defaults: storage).remoteImages = false
        XCTAssertEqual(AppSettings(defaults: storage).remoteImages, false)
        XCTAssertEqual(AppSettings(defaults: MemorySettings()).remoteImages, true)
    }

    /// The unit test host never reads the user's notes folder, so make check stays off real notes
    /// once Margin is installed (M8-P2-4).
    func testTestRunsAndTheUnitTestHostKeepSettingsInMemory() {
        XCTAssertTrue(AppDelegate.runsIsolated(arguments: ["Margin", "-MarginNotesRoot", "/tmp/notes"], environment: [:]))
        XCTAssertTrue(AppDelegate.runsIsolated(arguments: ["Margin"], environment: ["XCTestConfigurationFilePath": "/tmp/x.xctestconfiguration"]))
        XCTAssertFalse(AppDelegate.runsIsolated(arguments: ["Margin"], environment: [:]))
    }
}
