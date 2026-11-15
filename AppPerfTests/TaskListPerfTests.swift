import Foundation
import XCTest
@testable import Margin

/// Open Tasks over the seeded 5,000-note corpus (M24.24), where 4,839 notes hold an open task.
/// tools/perf-search.sh builds this target in the Perf configuration and passes MARGIN_CORPUS and
/// MARGIN_PERF_OUT.
final class TaskListPerfTests: XCTestCase {
    func testOpenTasks() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let corpus = env["MARGIN_CORPUS"], let output = env["MARGIN_PERF_OUT"] else { throw BasePerfTests.MissingEnvironment() }
        let root = URL(fileURLWithPath: corpus, isDirectory: true)
        let store = NoteStore(root: root)
        let metas = try await store.scan()
        let index = NoteIndex()
        await index.build(root: root, notes: metas)

        var samples: [Double] = []
        var list = TaskList(notes: [], more: 0)
        for _ in 0..<20 {
            let start = ContinuousClock.now
            list = await OpenTasks.list(among: metas, index: index, store: store)
            samples.append((ContinuousClock.now - start) / .milliseconds(1))
        }
        let tasks = list.notes.reduce(0) { $0 + $1.tasks.count }
        // A probe that lists nothing proves nothing, so it must reach the limit and leave notes unread.
        XCTAssertGreaterThanOrEqual(tasks, OpenTasks.limit)
        XCTAssertGreaterThan(list.more, 0)
        let result: [String: Any] = [
            "metric": "Open Tasks, 5,000-note corpus",
            "value": PerfStats.percentile(samples, 95) ?? -1,
            "unit": "ms",
            "stat": "p95",
            "detail": ["samples": samples.count, "p50": PerfStats.percentile(samples, 50) ?? -1, "max": samples.max() ?? -1, "notes": list.notes.count, "tasks": tasks, "more": list.more],
        ]
        try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: output).appendingPathComponent("tasks.json"))
    }
}
