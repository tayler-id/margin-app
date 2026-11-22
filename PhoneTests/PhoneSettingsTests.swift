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
