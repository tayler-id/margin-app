import Foundation
import XCTest
@testable import Margin

/// A base evaluated over the seeded 5,000-note corpus (M28.10). tools/perf-search.sh builds this
/// target in the Perf configuration and passes MARGIN_CORPUS and MARGIN_PERF_OUT.
final class BasePerfTests: XCTestCase {
    struct MissingEnvironment: Error, CustomStringConvertible {
        var description: String { "MARGIN_CORPUS and MARGIN_PERF_OUT must be set; run make perf-search" }
    }

    /// From a test most notes fail to no filter at all, which makes every note a row.
    static let bases: [(name: String, request: EvaluateBase)] = [
        ("status is draft", EvaluateBase(filter: .test(#"status == "draft""#), columns: ["file.name", "status", "priority", "due"])),
        ("open and urgent", EvaluateBase(filter: .and([.test("priority >= 3"), .test(#"status != "done""#)]), columns: ["file.name", "status", "priority"])),
        ("due before today", EvaluateBase(filter: .test("due < today()"), columns: ["file.name", "due", "file.tags"])),
        ("text and folder", EvaluateBase(filter: .or([.test(#"title.contains("a")"#), .test(#"file.inFolder("Projects")"#)]), columns: ["file.name", "file.folder", "file.mtime"])),
        ("every note", EvaluateBase(filter: nil, columns: ["file.name", "file.folder", "file.mtime", "file.tags"])),
    ]

    func testBaseEvaluation() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let corpus = env["MARGIN_CORPUS"], let output = env["MARGIN_PERF_OUT"] else { throw MissingEnvironment() }
        let root = URL(fileURLWithPath: corpus, isDirectory: true)
        let metas = try await NoteStore(root: root).scan()
        let index = NoteIndex()
        await index.build(root: root, notes: metas)
        let count = await index.count
        XCTAssertEqual(count, 5000)

        var samples: [Double] = []
        var rows: [String: Int] = [:]
        for base in Self.bases {
            for _ in 0..<20 {
                let start = ContinuousClock.now
                let found = await index.evaluate(base.request, today: "2026-11-09")
                samples.append((ContinuousClock.now - start) / .milliseconds(1))
                XCTAssertEqual(found.unreadable, [], base.name)
                rows[base.name] = found.rows.count
            }
        }
        // A probe that reads nothing proves nothing, so each base must find notes and the last all of them.
        XCTAssertEqual(rows["every note"], 5000)
        for base in Self.bases { XCTAssertGreaterThan(rows[base.name] ?? 0, 0, base.name) }
        let result: [String: Any] = [
            "metric": "Base evaluation, 5,000-note corpus",
            "value": PerfStats.percentile(samples, 95) ?? -1,
            "unit": "ms",
            "stat": "p95",
            "detail": ["bases": Self.bases.count, "samples": samples.count, "p50": PerfStats.percentile(samples, 50) ?? -1, "max": samples.max() ?? -1, "rows": rows],
        ]
        try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: output).appendingPathComponent("base.json"))
    }
}
