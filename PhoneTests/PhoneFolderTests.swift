import XCTest
@testable import MarginPhone

/// M37.F2: the folder's security scope, a folder that fails to open, and a switch of folders.
@MainActor
final class PhoneFolderTests: XCTestCase {
    private var first: URL!
    private var second: URL!
    private var defaults: UserDefaults!

    override func setUp() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("PhoneFolderTests-\(UUID().uuidString)")
        first = base.appendingPathComponent("Harbour")
        second = base.appendingPathComponent("Garden")
        for folder in [first!, second!] { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }
        try Data("# Pier\n\nForty metres.\n".utf8).write(to: first.appendingPathComponent("Pier.md"))
        try Data("# Beds\n\nFour raised beds.\n".utf8).write(to: second.appendingPathComponent("Beds.md"))
        defaults = UserDefaults(suiteName: "PhoneFolderTests-\(UUID().uuidString)")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: first.deletingLastPathComponent())
    }

    /// What the scope and the bookmark saw, in order.
    private final class Journal: @unchecked Sendable {
        private let lock = NSLock()
        private var opened: Set<String> = []
        private var written: [String] = []
        var lines: [String] { lock.withLock { written } }
        func isOpen(_ name: String) -> Bool { lock.withLock { opened.contains(name) } }
        func note(_ line: String) { lock.withLock { written.append(line) } }
        func start(_ name: String) { lock.withLock { opened.insert(name); written.append("start \(name)") } }
        func stop(_ name: String) { lock.withLock { opened.remove(name); written.append("stop \(name)") } }
    }

    /// A scope that remembers which folders are open, and a bookmark maker that refuses a folder whose
    /// scope is closed, as iOS refuses a picked folder outside its scope.
    private func model(_ journal: Journal, stale: Bool = false) -> PhoneModel {
        let access = FolderAccess(defaults: defaults, bookmark: { folder in
            guard journal.isOpen(folder.lastPathComponent) else {
                journal.note("bookmark refused \(folder.lastPathComponent)")
                throw CocoaError(.fileReadNoPermission)
            }
            journal.note("bookmark \(folder.lastPathComponent)")
            return Data(folder.path.utf8)
        }, resolve: { data in (URL(fileURLWithPath: String(decoding: data, as: UTF8.self), isDirectory: true), stale) })
        let scope = SecurityScope(start: { folder in
            journal.start(folder.lastPathComponent)
            return true
        }, stop: { journal.stop($0.lastPathComponent) })
        return PhoneModel(access: access, scope: scope)
    }

    func testAPickedFolderIsBookmarkedInsideItsScope() async throws {
        let journal = Journal()
        let model = model(journal)
        await model.pick(first)
        XCTAssertEqual(journal.lines, ["start Harbour", "bookmark Harbour"])
        XCTAssertEqual(model.folderName, "Harbour")
        XCTAssertEqual(defaults.data(forKey: "notesFolderBookmark"), Data(first.path.utf8))
    }

    func testAStaleBookmarkIsWrittenAgainInsideTheScope() async throws {
        defaults.set(Data(first.path.utf8), forKey: "notesFolderBookmark")
        let journal = Journal()
        let model = model(journal, stale: true)
        await model.start()
        XCTAssertEqual(journal.lines, ["start Harbour", "bookmark Harbour"])
        XCTAssertEqual(model.folderName, "Harbour")
    }

    func testAFolderThatFailsToOpenLeavesTheOneOpenWithTheReason() async throws {
        let journal = Journal()
        let model = model(journal)
        await model.pick(first)
        let gone = second.deletingLastPathComponent().appendingPathComponent("Gone")
        await model.pick(gone)
        XCTAssertEqual(model.folderName, "Harbour")
        XCTAssertEqual(model.shown.map(\.title), ["Pier"])
        XCTAssertEqual(model.problem, "Margin could not open “Gone”. The file “Gone” couldn’t be opened because there is no such file.")
        XCTAssertEqual(journal.lines, ["start Harbour", "bookmark Harbour", "start Gone", "stop Gone"])
        XCTAssertEqual(defaults.data(forKey: "notesFolderBookmark"), Data(first.path.utf8), "the bookmark still names the folder that opened")
    }

    func testSwitchingFoldersClearsTheSearchAndClosesTheOpenNote() async throws {
        let journal = Journal()
        let model = model(journal)
        let editor = PhoneEditor(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")))
        await model.pick(first)
        await model.search("pier")
        let pier = try XCTUnwrap(model.shown.first)
        _ = try await model.show(pier, in: editor)
        try await editor.host.send(.runCommand(RunCommand(name: "caret", text: "Forty metres.")))
        try await editor.host.send(.insertText(InsertText(id: pier.id, text: " From the wall.")))
        await model.pick(second)
        XCTAssertEqual(model.folderName, "Garden")
        XCTAssertEqual(model.query, "")
        XCTAssertEqual(model.shown.map(\.title), ["Beds"])
        XCTAssertNil(editor.openNote)
        XCTAssertEqual(try String(contentsOf: first.appendingPathComponent("Pier.md"), encoding: .utf8), "# Pier\n\nForty metres. From the wall.\n", "the note left was saved first")
        XCTAssertEqual(journal.lines, ["start Harbour", "bookmark Harbour", "start Garden", "bookmark Garden", "stop Harbour"])
    }
}
