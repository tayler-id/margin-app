import WebKit
import XCTest
@testable import MarginPhone

/// M38.F3: an iPhone app cannot end another process, and loading a hung page again does not revive it,
/// so the phone's host makes a new web view in place of the hung one, and the note opens again with its
/// HTML blocks held.
@MainActor
final class PhoneHangTests: XCTestCase {
    private var root: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PhoneHangTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    /// What the page answers to `script` within a second, as text, or nil when it does not answer, so a
    /// hung page fails the test rather than holding it.
    private func answer(_ editor: PhoneEditor, _ script: String) async -> String? {
        final class Once {
            var done = false
        }
        let once = Once()
        return await withCheckedContinuation { (continuation: CheckedContinuation<String?, Never>) in
            Task { @MainActor in
                let value = try? await editor.host.webView.callAsyncJavaScript(script, arguments: [:], contentWorld: .page)
                guard !once.done else { return }
                once.done = true
                continuation.resume(returning: value.map { "\($0)" })
            }
            Task { @MainActor in
                try? await Task.sleep(for: .seconds(1))
                guard !once.done else { return }
                once.done = true
                continuation.resume(returning: nil)
            }
        }
    }

    func testANoteWhoseBlockNeverYieldsOpensAgainWithItsBlocksHeld() async throws {
        let note = "# Loop\n\n```{=html}\n<p id=\"out\">waiting</p><script>setTimeout(() => { for (;;) {} }, 300)</script>\n```\n"
        try Data(note.utf8).write(to: root.appendingPathComponent("Loop.md"))
        let editor = PhoneEditor(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")), watch: .init(interval: .milliseconds(250), limit: .seconds(1)))
        let store = NoteStore(root: root)
        _ = try await store.scan()
        try await editor.open(NoteID(relativePath: "Loop.md"), in: store)
        var line = ""
        for _ in 0..<40 {
            try await Task.sleep(for: .milliseconds(250))
            line = await answer(editor, "return document.querySelector('.html-held-line')?.textContent ?? ''") ?? ""
            if !line.isEmpty { break }
        }
        XCTAssertEqual(line, "Margin stopped this note's HTML blocks from running, since one kept Margin from answering. They run again when Margin opens next.")
        XCTAssertEqual(editor.openNote, NoteID(relativePath: "Loop.md"))
        let frames = await answer(editor, "return document.querySelectorAll('iframe.html-frame').length")
        XCTAssertEqual(frames, "0")
    }
}
