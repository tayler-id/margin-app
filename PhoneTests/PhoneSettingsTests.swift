import XCTest
@testable import MarginPhone

/// M37.6: the phone's settings, kept in the Mac's own `AppSettings` and sent to the page.
@MainActor
final class PhoneSettingsTests: XCTestCase {
    private var root: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PhoneSettingsTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("# Pier\n\nForty metres.\n".utf8).write(to: root.appendingPathComponent("Pier.md"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func css(_ editor: PhoneEditor, _ script: String) async -> String {
        (try? await editor.host.webView.callAsyncJavaScript(script, arguments: [:], contentWorld: .page)) as? String ?? ""
    }

    /// M37.F2: the flavor and hidden marks reach the page, not only the phone's settings.
    func testTheFlavorAndHiddenMarksReachThePage() async throws {
        try Data("# Pier\n\nSome **bold** by [[Tides]].\n".utf8).write(to: root.appendingPathComponent("Pier.md"))
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PhoneSettingsTests-\(UUID().uuidString)"))
        PhoneEditor.prepare(defaults)
        let editor = PhoneEditor(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")), settings: AppSettings(defaults: defaults))
        let store = NoteStore(root: root)
        _ = try await store.scan()
        try await editor.open(NoteID(relativePath: "Pier.md"), in: store)
        let content = "return document.querySelector('.cm-content')?.textContent ?? ''"
        try await editor.apply(.hideSyntax(false))
        let marked = await css(editor, content)
        XCTAssertTrue(marked.contains("Some **bold** by"), marked)
        try await editor.apply(.hideSyntax(true))
        let hidden = await css(editor, content)
        XCTAssertTrue(hidden.contains("Some bold by"), hidden)
        try await editor.apply(.profile(.github))
        let github = try await body(editor)
        XCTAssertTrue(github.contains("<p>Some <strong>bold</strong> by [[Tides]].</p>"), github)
        try await editor.apply(.profile(.all))
        let all = try await body(editor)
        XCTAssertTrue(all.contains("class=\"wikilink\""), all)
    }

    private func body(_ editor: PhoneEditor) async throws -> String {
        let reply = try await editor.host.send(.renderHTML)
        return try JSONDecoder().decode(RenderedHTML.self, from: JSONSerialization.data(withJSONObject: try XCTUnwrap(reply))).html
    }

    func testEachSettingIsKeptForTheNextLaunchAndReachesThePage() async throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PhoneSettingsTests-\(UUID().uuidString)"))
        PhoneEditor.prepare(defaults)
        let editor = PhoneEditor(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")), settings: AppSettings(defaults: defaults))
        let store = NoteStore(root: root)
        _ = try await store.scan()
        try await editor.open(NoteID(relativePath: "Pier.md"), in: store)
        let size = "return getComputedStyle(document.documentElement).getPropertyValue('--text-size').trim()"
        let sepia = "return String((document.getElementById('margin-theme')?.textContent ?? '').length > 0)"
        let first = await css(editor, size)
        XCTAssertEqual(first, "17px", "the phone starts at 17 points")
        try await editor.apply(.fontSize(20))
        try await editor.apply(.theme(.sepia))
        try await editor.apply(.profile(.github))
        try await editor.apply(.hideSyntax(true))
        let after = await css(editor, size)
        XCTAssertEqual(after, "20px")
        let themed = await css(editor, sepia)
        XCTAssertEqual(themed, "true")
        let next = AppSettings(defaults: defaults)
        XCTAssertEqual(next.fontSize, 20)
        XCTAssertEqual(next.theme, .sepia)
        XCTAssertEqual(next.defaultProfile, .github)
        XCTAssertTrue(next.hideSyntax)
        XCTAssertEqual(editor.pageSettings.runsCode, false, "the phone never runs code")
    }
}
