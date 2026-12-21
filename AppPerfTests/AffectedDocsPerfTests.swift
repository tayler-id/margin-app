import Foundation
import XCTest
@testable import Margin

/// Affected Docs… over the seeded 5,000-note corpus (M36.F4), with 50 notes of snippets added for the
/// probe and taken away after it, half of them changed at their source. tools/perf-search.sh passes
/// MARGIN_CORPUS and MARGIN_PERF_OUT.
final class AffectedDocsPerfTests: XCTestCase {
    private var added: URL?
    private var repository: URL?

    override func tearDown() async throws {
        for url in [added, repository].compactMap({ $0 }) { try? FileManager.default.removeItem(at: url) }
    }

    func testAffectedDocs() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let corpus = env["MARGIN_CORPUS"], let output = env["MARGIN_PERF_OUT"] else { throw BasePerfTests.MissingEnvironment() }
        let root = URL(fileURLWithPath: corpus, isDirectory: true)
        let folder = root.appendingPathComponent("Affected probe")
        let repo = FileManager.default.temporaryDirectory.appendingPathComponent("affected-probe-\(UUID().uuidString)")
        added = folder
        repository = repo
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: repo, withIntermediateDirectories: true)
        try Data("a\nb\nc\n".utf8).write(to: repo.appendingPathComponent("user.ts"))
        let same = RepositoryRead.sha("a\nb")
        for number in 0..<50 {
            let sha = number.isMultiple(of: 2) ? same : "000000000000"
            try Data("# Snippet \(number)\n\n```ts origin=api/user.ts#L1-L2 sha=\(sha)\na\nb\n```\n".utf8).write(to: folder.appendingPathComponent("Snippet \(number).md"))
        }
        let store = NoteStore(root: root)
        let metas = try await store.scan()
        XCTAssertEqual(metas.count, 5_050, "the probe reads the whole corpus and its own notes")
        let index = NoteIndex()
        await index.build(root: root, notes: metas)
        let repositories = [Repository(name: "api", path: repo.path)]
        var samples: [Double] = []
        var rows: [AffectedRow] = []
        for _ in 0..<20 {
            let start = ContinuousClock.now
            let marked = Set(await index.notes(of: .repository))
            rows = await AffectedScan.rows(among: metas, marked: marked, store: store, repositories: repositories)
            samples.append((ContinuousClock.now - start) / .milliseconds(1))
        }
        // A probe that finds nothing proves nothing, so it must list each changed snippet and no other.
        XCTAssertEqual(rows.count, 25)
        XCTAssertEqual(Set(rows.map(\.kind)), [.changed])
        let result: [String: Any] = [
            "metric": "Affected Docs, 5,000-note corpus",
            "value": PerfStats.percentile(samples, 95) ?? -1,
            "unit": "ms",
            "stat": "p95",
            "detail": ["samples": samples.count, "p50": PerfStats.percentile(samples, 50) ?? -1, "max": samples.max() ?? -1, "notes": metas.count, "rows": rows.count],
        ]
        try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: output).appendingPathComponent("affected.json"))
    }
}
