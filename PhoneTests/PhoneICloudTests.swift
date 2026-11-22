import XCTest
@testable import MarginPhone

/// M37.5: a folder in iCloud Drive. A note still in the cloud is fetched before it opens, and another
/// device's changes reach the list and the open note.
@MainActor
final class PhoneICloudTests: XCTestCase {
    private var root: URL!
    private var defaults: UserDefaults!

    /// What the store asked iCloud to download, by file name.
    private final class Asked: @unchecked Sendable {
        private let lock = NSLock()
        private var names: [String] = []
        func add(_ url: URL) { lock.withLock { names.append(url.lastPathComponent) } }
        var all: [String] { lock.withLock { names } }
    }

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PhoneICloudTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("# Pier\n\nForty metres.\n".utf8).write(to: root.appendingPathComponent("Pier.md"))
        try Data("".utf8).write(to: root.appendingPathComponent("Far.md"))
        defaults = UserDefaults(suiteName: "PhoneICloudTests-\(UUID().uuidString)")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func model(asked: Asked = Asked()) -> PhoneModel {
        PhoneModel(access: FolderAccess(defaults: defaults), makeStore: { folder in
            NoteStore(root: folder, startDownload: { asked.add($0) }, isDataless: { $0.lastPathComponent == "Far.md" })
        })
    }

    private func editor() throws -> PhoneEditor {
        PhoneEditor(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")))
    }

    /// Another device's write, which iCloud makes through a file coordinator as this one does.
    private func writeElsewhere(_ name: String, _ text: String) {
        var failure: NSError?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: root.appendingPathComponent(name), options: .forReplacing, error: &failure) { url in
            try? Data(text.utf8).write(to: url)
        }
        XCTAssertNil(failure)
    }

    private func pageText(_ editor: PhoneEditor) async -> String {
        (try? await editor.host.webView.callAsyncJavaScript("return document.querySelector('.cm-content')?.textContent ?? ''", arguments: [:], contentWorld: .page)) as? String ?? ""
    }

    func testANoteStillInICloudIsAskedForAndSaysSoWithoutOpening() async throws {
        let asked = Asked()
        let model = model(asked: asked)
        try await model.open(root)
        let far = try XCTUnwrap(model.shown.first { $0.title == "Far" })
        let editor = try editor()
        let opened = try await model.show(far, in: editor)
        XCTAssertFalse(opened)
        XCTAssertEqual(model.notice, "Far is downloading from iCloud. It opens when it arrives.")
        XCTAssertEqual(asked.all, ["Far.md"])
        XCTAssertNil(editor.openNote)
    }

    func testANoteAnotherDeviceAddsJoinsTheList() async throws {
        let model = model()
        try await model.open(root)
        writeElsewhere("Tides.md", "# Tides\n\nLow water at six.\n")
        for _ in 0..<40 where !model.shown.contains(where: { $0.title == "Tides" }) { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertTrue(model.shown.contains { $0.title == "Tides" }, "the list holds \(model.shown.map(\.title))")
    }

    func testAnOutsideEditToTheOpenNoteReachesThePage() async throws {
        let model = model()
        try await model.open(root)
        let editor = try editor()
        let pier = try XCTUnwrap(model.shown.first { $0.title == "Pier" })
        let opened = try await model.show(pier, in: editor)
        XCTAssertTrue(opened)
        writeElsewhere("Pier.md", "# Pier\n\nForty-two metres.\n")
        for _ in 0..<40 where !(await pageText(editor)).contains("Forty-two") { try await Task.sleep(for: .milliseconds(100)) }
        let shown = await pageText(editor)
        XCTAssertTrue(shown.contains("Forty-two metres."), "the page shows \(shown)")
        // The store took the outside text as the note's base, so the next save leaves no conflict copy.
        try await editor.host.send(.runCommand(RunCommand(name: "caret", text: "Forty-two metres.")))
        try await editor.host.send(.insertText(InsertText(id: pier.id, text: " Calm.")))
        let saved = await editor.flush()
        XCTAssertEqual(saved, .written)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).filter { !$0.hasPrefix(".") }.sorted(), ["Far.md", "Pier.md"])
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Pier.md"), encoding: .utf8), "# Pier\n\nForty-two metres. Calm.\n")
    }

    func testThePhonesOwnSaveIsNotTakenForAnOutsideEdit() async throws {
        let model = model()
        try await model.open(root)
        let editor = try editor()
        let pier = try XCTUnwrap(model.shown.first { $0.title == "Pier" })
        let opened = try await model.show(pier, in: editor)
        XCTAssertTrue(opened)
        let before = model.revision
        let saved = await editor.save(Save(id: pier.id, epoch: 1, version: 5, text: "# Pier\n\nMine.\n"))
        XCTAssertEqual(saved.outcome, .written)
        for _ in 0..<30 where model.revision == before { try await Task.sleep(for: .milliseconds(100)) }
        // M37.F2: the presenter heard the save, so a count of zero means the page was left alone.
        XCTAssertGreaterThan(model.revision, before, "the presenter heard the phone's own save")
        try await Task.sleep(for: .milliseconds(500))
        XCTAssertEqual(editor.outsideChanges, 0)
        let shown = await pageText(editor)
        XCTAssertTrue(shown.contains("Forty metres.") && !shown.contains("Mine."), "the page shows \(shown)")
    }

    /// Whether Far.md is still only in iCloud, which a test changes as the note arrives.
    private final class Cloud: @unchecked Sendable {
        private let lock = NSLock()
        private var far = true
        var farIsDataless: Bool {
            get { lock.withLock { far } }
            set { lock.withLock { far = newValue } }
        }
    }

    /// M37.F2: the model opens a note iCloud was still sending once it arrives, with no screen asking again.
    func testANoteStillInICloudOpensWhenItArrives() async throws {
        let cloud = Cloud()
        let model = PhoneModel(access: FolderAccess(defaults: defaults), makeStore: { folder in
            NoteStore(root: folder, startDownload: { _ in }, isDataless: { $0.lastPathComponent == "Far.md" && cloud.farIsDataless })
        })
        try await model.open(root)
        let far = try XCTUnwrap(model.shown.first { $0.title == "Far" })
        let editor = try editor()
        let opened = try await model.show(far, in: editor)
        XCTAssertFalse(opened)
        XCTAssertEqual(model.waitingFor, far.id)
        cloud.farIsDataless = false
        writeElsewhere("Far.md", "# Far\n\nIt came.\n")
        for _ in 0..<40 where editor.openNote != far.id { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(editor.openNote, far.id)
        XCTAssertNil(model.waitingFor)
        XCTAssertNil(model.notice)
        let shown = await pageText(editor)
        XCTAssertTrue(shown.contains("It came."), "the page shows \(shown)")
    }
}
