import XCTest
@testable import Margin

/// M24.601: the selection popover's buttons, in the order and with the ones shown that Settings'
/// Format Bar keeps.
@MainActor
final class FormatBarTests: XCTestCase {
    private let blocks = ["editor.heading1", "editor.heading2", "editor.heading3", "editor.heading4", "editor.heading5", "editor.heading6", "editor.paragraph", "editor.bulletList", "editor.numberedList", "editor.taskItem", "editor.fence"]

    func testTheFirstBarShowsTheFiveFormatsAndHidesTheBlockCommands() {
        XCTAssertEqual(FormatBar.defaults.filter(\.shown).map(\.id), ["editor.bold", "editor.italic", "editor.strikethrough", "editor.inlineCode", "editor.link"])
        XCTAssertEqual(FormatBar.defaults.filter { !$0.shown }.map(\.id), blocks)
        XCTAssertEqual(FormatBar.title(of: "editor.heading2"), "Heading 2")
        XCTAssertEqual(FormatBar.title(of: "editor.inlineCode"), "Code")
    }

    func testAButtonMovesOnePlaceUpOrDownAndNotPastEitherEnd() {
        let bar = FormatBar.defaults
        XCTAssertEqual(FormatBar.moved(bar, at: 1, by: -1).prefix(3).map(\.id), ["editor.italic", "editor.bold", "editor.strikethrough"])
        XCTAssertEqual(FormatBar.moved(bar, at: 0, by: 1).prefix(3).map(\.id), ["editor.italic", "editor.bold", "editor.strikethrough"])
        XCTAssertEqual(FormatBar.moved(bar, at: 0, by: -1), bar)
        XCTAssertEqual(FormatBar.moved(bar, at: bar.count - 1, by: 1), bar)
    }

    func testAKeptListLeavesOutAnIdMarginDoesNotHaveAndAddsTheOnesItLacksHidden() {
        let kept = [FormatBarButton(id: "editor.link", shown: true), FormatBarButton(id: "editor.gone", shown: true), FormatBarButton(id: "editor.bold", shown: false), FormatBarButton(id: "editor.link", shown: false)]
        let bar = FormatBar.normalized(kept)
        XCTAssertEqual(Array(bar.prefix(3)), [FormatBarButton(id: "editor.link", shown: true), FormatBarButton(id: "editor.bold", shown: false), FormatBarButton(id: "editor.italic", shown: false)])
        XCTAssertEqual(bar.map(\.id).sorted(), FormatBar.defaults.map(\.id).sorted(), "each button once")
    }

    func testSettingsKeepTheListAndAnUnreadableOneGivesTheFirst() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).formatBar, FormatBar.defaults)
        var bar = FormatBar.moved(FormatBar.defaults, at: 6, by: -1)
        bar[5].shown = true
        AppSettings(defaults: storage).formatBar = bar
        XCTAssertEqual(AppSettings(defaults: storage).formatBar, bar)
        storage.set("not a list", forKey: "formatBar")
        XCTAssertEqual(AppSettings(defaults: storage).formatBar, FormatBar.defaults)
        storage.set(Data(#"[{"id":"editor.link","shown":true}]"#.utf8), forKey: "formatBar")
        let older = AppSettings(defaults: storage).formatBar
        XCTAssertEqual(older.first, FormatBarButton(id: "editor.link", shown: true), "a list kept by an older Margin")
        XCTAssertEqual(older.count, FormatBar.catalog.count, "with each button it lacks added")
    }

    func testSettingsWindowMovesShowsAndRestoresAndReportsEachChange() {
        let window = SettingsModel()
        var reported: [[FormatBarButton]] = []
        window.onFormatBarChange = { reported.append($0) }
        window.show(formatBar: FormatBar.defaults)
        window.moveFormatButton(at: 5, by: -1)
        window.setFormatButton(at: 4, shown: true)
        XCTAssertEqual(window.formatBar.prefix(6).map(\.id), ["editor.bold", "editor.italic", "editor.strikethrough", "editor.inlineCode", "editor.heading1", "editor.link"])
        XCTAssertEqual(window.formatBar.dropFirst(4).first, FormatBarButton(id: "editor.heading1", shown: true))
        window.restoreFormatBar()
        XCTAssertEqual(window.formatBar, FormatBar.defaults)
        XCTAssertEqual(reported.count, 3)
        XCTAssertEqual(reported.last, FormatBar.defaults)
    }

    func testThePageIsToldTheShownButtonsInTheirOrder() async {
        let editor = FakeEditor()
        let settings = AppSettings(defaults: MemorySettings())
        let model = AppModel(editor: editor, settings: settings)
        var bar = FormatBar.defaults
        bar[0].shown = false
        bar = FormatBar.moved(bar, at: 6, by: -6)
        bar[0].shown = true
        settings.formatBar = bar
        await model.sendFormatBar()
        XCTAssertEqual(editor.sent, [.formatBar(FormatBarIDs(ids: ["editor.heading2", "editor.italic", "editor.strikethrough", "editor.inlineCode", "editor.link"]))])
    }
}
