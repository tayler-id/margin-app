import XCTest
@testable import Margin

/// M36.4: a connected repository is a folder Margin reads and never writes (D50).
@MainActor
final class RepositoryTests: XCTestCase {
    private var base: URL!
    private var notes: URL { base.appendingPathComponent("Notes") }
    private var api: URL { base.appendingPathComponent("api") }

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("RepositoryTests-\(UUID().uuidString)")
        for folder in [notes, api.appendingPathComponent("src"), base.appendingPathComponent("Work")] {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        }
        try Data("a\nb\nc\nd\n".utf8).write(to: api.appendingPathComponent("src/user.ts"))
        try Data("secret\n".utf8).write(to: base.appendingPathComponent("secret.txt"))
        try FileManager.default.createSymbolicLink(atPath: api.appendingPathComponent("link.txt").path, withDestinationPath: "../secret.txt")
        try Data("# Plan\n".utf8).write(to: notes.appendingPathComponent("Plan.md"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    func testAReferenceNamesItsRepositoryPathAndLines() {
        XCTAssertEqual(RepositoryReference(parsing: "api/src/user.ts#L2-L3"), RepositoryReference(repository: "api", path: "src/user.ts", lines: 2...3))
        XCTAssertEqual(RepositoryReference(parsing: "api/src/user.ts#L4"), RepositoryReference(repository: "api", path: "src/user.ts", lines: 4...4))
        XCTAssertEqual(RepositoryReference(parsing: "api/src/user.ts"), RepositoryReference(repository: "api", path: "src/user.ts", lines: nil))
        XCTAssertEqual(RepositoryReference(parsing: "api/My%20File.md"), RepositoryReference(repository: "api", path: "My File.md", lines: nil))
        // M36.F3: the page escapes a # and a % in a name, and native reads them back once.
        XCTAssertEqual(RepositoryReference(parsing: "api/src/page%231.ts#L3-L5"), RepositoryReference(repository: "api", path: "src/page#1.ts", lines: 3...5))
        XCTAssertEqual(RepositoryReference(parsing: "my%20api/lib/100%25.txt#L1-L1"), RepositoryReference(repository: "my api", path: "lib/100%.txt", lines: 1...1))
        XCTAssertNil(RepositoryReference(parsing: "api"), "a repository with no file")
        XCTAssertNil(RepositoryReference(parsing: "api/src/user.ts#L3-L2"), "lines that run backward")
    }

    func testAReadRefusesAPathThatLeavesTheRepository() {
        let repository = Repository(name: "api", path: api.path)
        XCTAssertEqual(RepositoryRead.file(in: repository, path: "src/user.ts")?.lastPathComponent, "user.ts")
        XCTAssertEqual(RepositoryRead.file(in: repository, path: "src/../src/user.ts")?.lastPathComponent, "user.ts")
        XCTAssertNil(RepositoryRead.file(in: repository, path: "../secret.txt"))
        XCTAssertNil(RepositoryRead.file(in: repository, path: "/etc/hosts"))
        XCTAssertNil(RepositoryRead.file(in: repository, path: "link.txt"), "a link that points out of the folder")
        XCTAssertNil(RepositoryRead.file(in: repository, path: "src/gone.ts"))
    }

    func testLinesAndTheirHash() {
        XCTAssertEqual(RepositoryRead.lines(of: "a\nb\nc\nd\n", 2...3), "b\nc")
        XCTAssertEqual(RepositoryRead.lines(of: "a\nb\nc\nd\n", nil), "a\nb\nc\nd")
        XCTAssertNil(RepositoryRead.lines(of: "a\nb\nc\nd\n", 4...5))
        XCTAssertEqual(RepositoryRead.sha("b\nc"), "6c516cfc306e")
    }

    func testEachWorkspaceKeepsItsOwnRepositories() {
        let file = base.appendingPathComponent("Support/workspaces.json")
        let store = WorkspaceStore(file: file)
        store.opened(base.appendingPathComponent("Work"))
        store.opened(notes)
        XCTAssertNil(store.addRepository(api, to: notes))
        XCTAssertEqual(store.addRepository(api, to: notes), "api is already a repository of this workspace.")
        XCTAssertEqual(WorkspaceStore(file: file).repositories(in: notes), [Repository(name: "api", path: WorkspaceStore.path(of: api))])
        XCTAssertEqual(store.repositories(in: base.appendingPathComponent("Work")), [])
        store.removeRepository(named: "api", from: notes)
        XCTAssertEqual(WorkspaceStore(file: file).repositories(in: notes), [])
    }

    private func model() async throws -> (AppModel, [URL]) {
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = base.appendingPathComponent("Retrieval")
        try await model.choose(notes, remember: false)
        await model.stopWatching()
        XCTAssertNil(model.addRepository(api))
        return (model, [])
    }

    func testARepoLinkOpensItsFileAndNothingOutsideIt() async throws {
        let (model, _) = try await model()
        var opened: [String] = []
        let editor = URL(fileURLWithPath: "/Applications/Xcode.app")
        model.launchServices = LaunchServices(defaultApp: { _ in editor }, plainTextApps: { [editor] }, plainTextApp: { editor })
        model.openWith = { file, _ in opened.append(file.lastPathComponent) }
        model.openExternally = { opened.append("external \($0.lastPathComponent)") }
        model.reveal = { opened.append("revealed \($0.lastPathComponent)") }
        await model.openLink("repo:api/src/user.ts#L2-L3")
        await model.openLink("repo:api/../secret.txt")
        await model.openLink("repo:api/link.txt")
        await model.openLink("repo:other/src/user.ts")
        XCTAssertEqual(opened, ["user.ts"])
    }

    func testReadRepoLinesAnswersTheLinesAndTheirHashOrWhy() async throws {
        let (model, _) = try await model()
        XCTAssertEqual(model.readRepoLines(ReadRepoLines(repository: "api", path: "src/user.ts", from: 2, to: 3)), RepoLines(text: "b\nc", sha: "6c516cfc306e"))
        XCTAssertEqual(model.readRepoLines(ReadRepoLines(repository: "api", path: "src/user.ts", from: 4, to: 9)), RepoLines(problem: "src/user.ts has 4 lines."))
        XCTAssertEqual(model.readRepoLines(ReadRepoLines(repository: "api", path: "../secret.txt", from: 1, to: 1)), RepoLines(problem: "Margin reads only files inside api."))
        XCTAssertEqual(model.readRepoLines(ReadRepoLines(repository: "web", path: "x.ts", from: 1, to: 1)), RepoLines(problem: "This workspace has no repository named web."))
        XCTAssertEqual(model.repositoryList(), RepositoryList(repositories: [RepositoryEntry(name: "api")]))
    }

    /// The open panel can leave the repository, so its answer is checked as a link is.
    func testAPickedFileAnswersItsPathInTheRepositoryOrWhy() async throws {
        let (model, _) = try await model()
        model.pickFile = { [api] _ in api.appendingPathComponent("src/user.ts") }
        XCTAssertEqual(model.pickRepoFile(PickRepoFile(repository: "api")), RepoFilePicked(path: "src/user.ts"))
        model.pickFile = { [base] _ in base?.appendingPathComponent("secret.txt") }
        XCTAssertEqual(model.pickRepoFile(PickRepoFile(repository: "api")), RepoFilePicked(problem: "Margin reads only files inside api."))
        model.pickFile = { _ in nil }
        XCTAssertEqual(model.pickRepoFile(PickRepoFile(repository: "api")), RepoFilePicked(), "Cancel picks nothing")
    }

    func testSettingsShowsTheRepositoriesAndSendsAddAndRemove() {
        let settings = SettingsModel()
        var added = 0
        var removed: [String] = []
        settings.onAddRepository = { added += 1 }
        settings.onRemoveRepository = { removed.append($0) }
        settings.show(repositories: [Repository(name: "api", path: "/Users/someone/code/api")], problem: "api is already a repository of this workspace.")
        XCTAssertEqual(settings.repositories.map(\.name), ["api"])
        XCTAssertEqual(settings.repositoryProblem, "api is already a repository of this workspace.")
        settings.addRepository()
        settings.removeRepository("api")
        XCTAssertEqual(added, 1)
        XCTAssertEqual(removed, ["api"])
    }
}
