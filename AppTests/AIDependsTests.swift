import XCTest
@testable import Margin

final class AIDependsParseTests: XCTestCase {
    func testFrontMatterNamesItsNotes() {
        for (text, targets) in [
            ("---\ndepends: [[Spec]]\n---\nBody\n", ["Spec"]),
            ("---\ntitle: x\ndepends: [[Spec]], [[Plans/Road map]]\n---\n", ["Spec", "Plans/Road map"]),
            ("---\nDEPENDS: [[Spec#Pricing]]\n---\n", ["Spec"]),
            ("---\ndepends:\n  - [[One]]\n  - [[Two]]\nother: x\n---\n", ["One", "Two"]),
            ("---\ndepends: \"[[Spec]]\"\n---\n", ["Spec"]),
            ("---\ndepends:\n  - [[One]]\nother:\n  - [[Two]]\n---\n", ["One"]),
            ("---\r\ndepends: [[Spec]]\r\n---\r\n", ["Spec"]),
        ] as [(String, [String])] {
            XCTAssertEqual(AIDepends.targets(in: text), targets, text)
        }
    }

    func testOnlyFrontMatterCounts() {
        for text in ["depends: [[Spec]]\n", "---\ntitle: x\n---\ndepends: [[Spec]]\n", "---\ndepends: [[Spec]]\n", "---\ndependson: [[Spec]]\n---\n", "---\ndepends: Spec\n---\n", ""] {
            XCTAssertEqual(AIDepends.targets(in: text), [], text)
        }
    }
}

@MainActor
final class AIDependsModelTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!
    private let old = Date(timeIntervalSince1970: 1_000_000)
    private let new = Date(timeIntervalSince1970: 2_000_000)

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AIDependsModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try Data(#"{"exclude": ["Private"]}"#.utf8).write(to: root.appendingPathComponent(".margin/ai.json"))
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
    }

    override func tearDown() async throws {
        await model.stopWatching()
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private func write(_ path: String, _ text: String, at date: Date) throws {
        let url = root.appendingPathComponent(path)
        try Data(text.utf8).write(to: url)
        try FileManager.default.setAttributes([.modificationDate: date], ofItemAtPath: url.path)
    }

    func testANoteOlderThanWhatItDependsOnNeedsReview() async throws {
        try write("Spec.md", "The spec\n", at: new)
        try write("Plan.md", "---\ndepends: [[Spec]]\n---\nPlan\n", at: old)
        try await model.choose(root, remember: false)
        let rows = await model.needsReview()
        XCTAssertEqual(rows, [DependsRow(id: NoteID(relativePath: "Plan.md"), target: "Spec", dependency: NoteID(relativePath: "Spec.md"), state: .changed)])
    }

    func testANoteNewerThanWhatItDependsOnDoesNot() async throws {
        try write("Spec.md", "The spec\n", at: old)
        try write("Plan.md", "---\ndepends: [[Spec]]\n---\nPlan\n", at: new)
        try await model.choose(root, remember: false)
        let rows = await model.needsReview()
        XCTAssertEqual(rows, [])
    }

    func testAMissingDependencySaysSo() async throws {
        try write("Plan.md", "---\ndepends: [[Gone]]\n---\nPlan\n", at: new)
        try await model.choose(root, remember: false)
        let rows = await model.needsReview()
        XCTAssertEqual(rows, [DependsRow(id: NoteID(relativePath: "Plan.md"), target: "Gone", state: .missing)])
    }

    func testANoteWithNoDependsIsLeftOut() async throws {
        try write("Spec.md", "The spec depends on nothing\n", at: new)
        try write("Plan.md", "Plan\n", at: old)
        try await model.choose(root, remember: false)
        let rows = await model.needsReview()
        XCTAssertEqual(rows, [])
    }

    func testANoteKeptOutOfAIIsLeftOut() async throws {
        try write("Spec.md", "The spec\n", at: new)
        try write("Private/Plan.md", "---\ndepends: [[Spec]]\n---\nPlan\n", at: old)
        try await model.choose(root, remember: false)
        let rows = await model.needsReview()
        XCTAssertEqual(rows, [])
    }

    /// Its text would go with the run, so a kept-out note cannot be the thing a review reads.
    func testADependencyKeptOutOfAIReadsAsMissing() async throws {
        try write("Private/Spec.md", "The spec\n", at: new)
        try write("Plan.md", "---\ndepends: [[Private/Spec]]\n---\nPlan\n", at: old)
        try await model.choose(root, remember: false)
        let rows = await model.needsReview()
        XCTAssertEqual(rows, [DependsRow(id: NoteID(relativePath: "Plan.md"), target: "Private/Spec", state: .missing)])
    }

    func testRowsComeInPathOrder() async throws {
        try write("Spec.md", "The spec\n", at: new)
        try write("B.md", "---\ndepends: [[Spec]]\n---\n", at: old)
        try write("A.md", "---\ndepends: [[Spec]]\n---\n", at: old)
        try await model.choose(root, remember: false)
        let rows = await model.needsReview()
        XCTAssertEqual(rows.map(\.id.relativePath), ["A.md", "B.md"])
    }
}
