import XCTest
@testable import Margin

/// M18.3: the user's templates are the `.md` files in `<notes root>/.margin/templates/`.
@MainActor
final class NoteTemplatesTests: XCTestCase {
    private func root() throws -> URL {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteTemplatesTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/templates"), withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        return root
    }

    private func write(_ text: String, _ name: String, in root: URL) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(".margin/templates/\(name)"))
    }

    func testEachMarkdownFileIsATemplateNamedForItsFileInFinderOrder() throws {
        let root = try root()
        try write("# $TITLE retro\n\n${1:What went well}\n", "Retro 10.md", in: root)
        try write("two\n", "Retro 2.md", in: root)
        try write("", "Empty.MD", in: root)
        XCTAssertEqual(NoteTemplates.read(root: root), [
            TemplateRow(name: "Empty", text: ""),
            TemplateRow(name: "Retro 2", text: "two\n"),
            TemplateRow(name: "Retro 10", text: "# $TITLE retro\n\n${1:What went well}\n"),
        ])
    }

    func testOtherFilesHiddenFilesAndFoldersAreLeftOut() throws {
        let root = try root()
        try write("kept", "Kept.md", in: root)
        try write("text", "Notes.txt", in: root)
        try write("hidden", ".Hidden.md", in: root)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/templates/Folder.md"), withIntermediateDirectories: true)
        XCTAssertEqual(NoteTemplates.read(root: root), [TemplateRow(name: "Kept", text: "kept")])
    }

    func testAFileThatIsNotUTF8IsLeftOut() throws {
        let root = try root()
        try write("fine", "Fine.md", in: root)
        try Data([0xFF, 0xFE, 0x41, 0xD8]).write(to: root.appendingPathComponent(".margin/templates/Broken.md"))
        XCTAssertEqual(NoteTemplates.read(root: root), [TemplateRow(name: "Fine", text: "fine")])
    }

    func testATemplateOverOneMegabyteIsLeftOut() throws {
        let root = try root()
        try write("small", "Small.md", in: root)
        try Data(repeating: 0x20, count: NoteSnippets.limit + 1).write(to: root.appendingPathComponent(".margin/templates/Huge.md"))
        try Data(repeating: 0x20, count: NoteSnippets.limit).write(to: root.appendingPathComponent(".margin/templates/Limit.md"))
        XCTAssertEqual(NoteTemplates.read(root: root).map(\.name), ["Limit", "Small"])
    }

    func testAFolderWithNoTemplatesFolderHasNone() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteTemplatesTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        XCTAssertEqual(NoteTemplates.read(root: root), [])
    }

    private func model(_ editor: FakeEditor) -> AppModel {
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        return model
    }

    func testTheModelSendsTheFoldersTemplatesWhenTheFolderOpens() async throws {
        let root = try root()
        try write("r", "Retro.md", in: root)
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        XCTAssertEqual(editor.sent.last { if case .templates = $0 { true } else { false } }, .templates(Templates(list: [TemplateRow(name: "Retro", text: "r")])))
        await model.stopWatching()
    }

    private func bare() throws -> URL {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteTemplatesTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        return root
    }

    private func templatesSent(_ editor: FakeEditor) -> [NativeToWeb] {
        editor.sent.filter { if case .templates = $0 { true } else { false } }
    }

    func testAFolderWithoutTemplatesSendsNothingToAPageThatHoldsNone() async throws {
        let root = try bare()
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        XCTAssertEqual(templatesSent(editor), [])
        await model.stopWatching()
    }

    func testAFolderWithoutTemplatesClearsWhatThePageHeldFromTheLastFolder() async throws {
        let first = try root()
        try write("r", "Retro.md", in: first)
        let second = try bare()
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = first.appendingPathExtension("snapshots")
        try await model.choose(first, remember: false)
        try await model.choose(second, remember: false)
        XCTAssertEqual(templatesSent(editor), [.templates(Templates(list: [TemplateRow(name: "Retro", text: "r")])), .templates(Templates(list: []))])
        await model.sendTemplates()
        XCTAssertEqual(templatesSent(editor).count, 2, "a page that was cleared is not cleared again")
        await model.stopWatching()
    }

    func testRemovingTheLastTemplateClearsThePage() async throws {
        let root = try root()
        try write("r", "Retro.md", in: root)
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        try FileManager.default.removeItem(at: root.appendingPathComponent(".margin/templates/Retro.md"))
        editor.sent.removeAll()
        await model.sendTemplates()
        XCTAssertEqual(editor.sent, [.templates(Templates(list: []))])
    }

    func testATemplateAddedToTheFolderReachesThePage() async throws {
        let root = try root()
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        try write("late", "Late.md", in: root)
        let wanted = NativeToWeb.templates(Templates(list: [TemplateRow(name: "Late", text: "late")]))
        for _ in 0..<100 where !editor.sent.contains(wanted) { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(editor.sent.contains(wanted))
        await model.stopWatching()
    }

    /// What the page was asked to show and do, for the notes these tests create.
    private func shown(_ editor: FakeEditor) -> [String] {
        editor.sent.compactMap { message in
            switch message {
            case .openDocument(let open): "openDocument \(open.id.relativePath) holding \(open.text.count)"
            case .runCommand(let command): "runCommand \(command.name) \(command.text ?? "no text")"
            default: nil
            }
        }
    }

    func testANoteCreatedFromATemplateOpensEmptyAndThenThePageIsToldToPutTheTemplateIn() async throws {
        let root = try bare()
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent.removeAll()
        await model.create(title: "Roadmap", template: "Spec")
        XCTAssertEqual(shown(editor), ["openDocument Roadmap.md holding 0", "runCommand insertTemplate Spec"])
        editor.sent.removeAll()
        await model.create(title: "Plain")
        XCTAssertEqual(shown(editor), ["openDocument Plain.md holding 0"], "a plain new note asks for no template")
    }

    func testMovingTheTemplatesFolderAwayClearsThePage() async throws {
        let root = try root()
        try write("r", "Retro.md", in: root)
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        try FileManager.default.moveItem(at: root.appendingPathComponent(".margin/templates"), to: root.appendingPathComponent(".margin/templates-old"))
        let wanted = NativeToWeb.templates(Templates(list: []))
        for _ in 0..<100 where !editor.sent.contains(wanted) { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(editor.sent.contains(wanted))
        await model.stopWatching()
    }

    func testMovingTheMarginFolderAwayClearsTheTemplatesToo() async throws {
        let root = try root()
        try write("r", "Retro.md", in: root)
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        try FileManager.default.moveItem(at: root.appendingPathComponent(".margin"), to: root.appendingPathComponent(".margin-old"))
        let wanted = NativeToWeb.templates(Templates(list: []))
        for _ in 0..<100 where !editor.sent.contains(wanted) { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(editor.sent.contains(wanted))
        await model.stopWatching()
    }

    func testAnOlderReadOfTheTemplatesThatFinishesLateDoesNotReplaceANewerOne() async throws {
        let root = try root()
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        let lock = NSLock()
        nonisolated(unsafe) var made = 0
        let gate = DispatchSemaphore(value: 0)
        model.readTemplates = { _ in
            lock.lock()
            made += 1
            let mine = made
            lock.unlock()
            guard mine == 1 else { return [TemplateRow(name: "New", text: "")] }
            gate.wait()
            return [TemplateRow(name: "Old", text: "")]
        }
        async let first: Void = model.sendTemplates()
        while lock.withLock({ made }) < 1 { try await Task.sleep(for: .milliseconds(5)) }
        await model.sendTemplates()
        gate.signal()
        await first
        XCTAssertEqual(templatesSent(editor), [.templates(Templates(list: [TemplateRow(name: "New", text: "")]))], "the read that began first is dropped")
    }

    func testAReloadedPageGetsTheTemplatesAgainAndAPageWithNoneGetsNothing() async throws {
        let root = try root()
        try write("r", "Retro.md", in: root)
        let editor = FakeEditor()
        let model = model(editor)
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent.removeAll()
        await model.sendTemplates(reloaded: true)
        XCTAssertEqual(editor.sent, [.templates(Templates(list: [TemplateRow(name: "Retro", text: "r")]))])
        try FileManager.default.removeItem(at: root.appendingPathComponent(".margin/templates/Retro.md"))
        editor.sent.removeAll()
        await model.sendTemplates(reloaded: true)
        XCTAssertEqual(editor.sent, [], "the reloaded page holds none, so there is nothing to clear")
    }
}
