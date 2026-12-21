import Foundation
import XCTest
@testable import Margin

/// Search and index build budgets on the seeded 5,000-note corpus. tools/perf-search.sh builds
/// this target in the Perf configuration and passes MARGIN_CORPUS and MARGIN_PERF_OUT.
final class SearchPerfTests: XCTestCase {
    struct MissingEnvironment: Error, CustomStringConvertible {
        var description: String { "MARGIN_CORPUS and MARGIN_PERF_OUT must be set; run make perf-search" }
    }

    /// Typing six searches a key at a time, plus one that matches nothing.
    static let queries: [String] = ["groceries list", "margin plan", "café", "\"oat milk\"", "release roadmap 2", "journal weekend", "xyzzy"]
        .flatMap { query in (1...query.count).map { String(query.prefix($0)) } }
        .filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }

    private func environment() throws -> (corpus: URL, output: URL) {
        let env = ProcessInfo.processInfo.environment
        guard let corpus = env["MARGIN_CORPUS"], let output = env["MARGIN_PERF_OUT"] else { throw MissingEnvironment() }
        return (URL(fileURLWithPath: corpus, isDirectory: true), URL(fileURLWithPath: output, isDirectory: true))
    }

    private func write(_ result: [String: Any], to name: String, in output: URL) throws {
        try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: output.appendingPathComponent(name))
    }

    /// From the start of the scan until every note is read, folded and stored. A 10 ms timer on
    /// the main queue runs meanwhile, and its longest gap shows whether the UI stays usable.
    @MainActor
    func testIndexBuild() async throws {
        let (corpus, output) = try environment()
        let gaps = MainQueueGaps()
        let start = ContinuousClock.now
        let metas = try await NoteStore(root: corpus).scan()
        let index = NoteIndex()
        await index.build(root: corpus, notes: metas)
        let elapsed = (ContinuousClock.now - start) / .milliseconds(1)
        let longestGap = gaps.stop()
        let count = await index.count
        XCTAssertEqual(count, 5000)
        try write([
            "metric": "Index build, 5,000 notes",
            "value": elapsed,
            "unit": "ms",
            "stat": "total",
            "detail": ["notes": count, "longestMainQueueGapMs": longestGap],
        ], to: "index-build.json", in: output)
    }

    /// M50.3: a new section store filled from the scanned corpus the way Margin fills it while AI
    /// is on, each note read through the store and cut under the folder's rules, then filled again
    /// with nothing changed, which costs a hash a note.
    @MainActor
    func testSectionStoreBuild() async throws {
        let (corpus, output) = try environment()
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("margin-perf-\(UUID().uuidString)/sections.sqlite")
        defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        let notes = NoteStore(root: corpus)
        let ids = try await notes.scan().filter { !$0.isPlaceholder }.map(\.id)
        let gaps = MainQueueGaps()
        let start = ContinuousClock.now
        let store = try SectionStore(file: file)
        let fill = Task.detached(priority: .utility) {
            await store.fill(ids, rules: AIWorkspace.read(root: corpus)) { id in (try? await notes.peek(id))?.text }
        }
        await fill.value
        let elapsed = (ContinuousClock.now - start) / .milliseconds(1)
        let longestGap = gaps.stop()
        let again = ContinuousClock.now
        await store.fill(ids, rules: AIWorkspace.read(root: corpus)) { id in (try? await notes.peek(id))?.text }
        let unchanged = (ContinuousClock.now - again) / .milliseconds(1)
        let sections = await store.sections()
        // M50.4: a note the rules take out rewrites the FTS5 index, so its words leave the file.
        let first = try XCTUnwrap(ids.first)
        let purging = ContinuousClock.now
        await store.update(first, text: "---\nai: false\n---\nKept out.", rules: AIWorkspace.read(root: corpus))
        let purge = (ContinuousClock.now - purging) / .milliseconds(1)
        let searching = ContinuousClock.now
        let hits = await store.search("release roadmap groceries")
        let search = (ContinuousClock.now - searching) / .milliseconds(1)
        XCTAssertFalse(hits.isEmpty)
        XCTAssertEqual(ids.count, 5000)
        XCTAssertEqual(Set(sections.map(\.note)).count, 5000)
        let bytes = try FileManager.default.attributesOfItem(atPath: file.path)[.size] as? Int ?? 0
        try write([
            "metric": "Section store build, 5,000 notes",
            "value": elapsed,
            "unit": "ms",
            "stat": "total",
            "detail": ["notes": ids.count, "sections": sections.count, "longestMainQueueGapMs": longestGap, "unchangedRefillMs": unchanged, "fileBytes": bytes, "purgeMs": purge, "searchMs": search],
        ], to: "section-build.json", in: output)
    }

    /// Words hashed into a vector as long as the on-device model's, so Find by meaning's index of
    /// 5,000 notes builds in seconds. The model itself is timed on each question apart.
    private struct HashEmbedder: TextEmbedder {
        let dimension: Int
        func vector(for text: String) throws -> [Float] {
            var vector = [Float](repeating: 0, count: dimension)
            for word in text.lowercased().split(whereSeparator: { !$0.isLetter }) {
                vector[word.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) % dimension }] += 1
            }
            let length = sqrt(vector.reduce(0) { $0 + $1 * $1 })
            return length == 0 ? vector : vector.map { $0 / length }
        }
    }

    static let questions = ["What is on the release roadmap?", "groceries for the weekend", "notes on the margin plan", "where did I buy oat milk",
                            "journal about the weekend trip", "café opening hours", "ideas for the garden", "what did we decide about sync",
                            "focus list for the draft", "river walk with the panel"]

    /// M50.6: one question's retrieval before the model starts, BM25, Find by meaning and titles fused,
    /// each passage's note read and its rules checked, as Ask About Notes runs it.
    @MainActor
    func testRetrieval() async throws {
        let (corpus, output) = try environment()
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("margin-perf-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: folder) }
        let notes = NoteStore(root: corpus)
        let ids = try await notes.scan().filter { !$0.isPlaceholder }.map(\.id)
        let rules = AIWorkspace.read(root: corpus)
        let sections = try SectionStore(file: folder.appendingPathComponent("sections.sqlite"))
        await sections.fill(ids, rules: rules) { id in (try? await notes.peek(id))?.text }
        let model = ContextualEmbedder()
        let dimension = try model.vector(for: "warm").count
        let semantic = SemanticIndex(embedder: HashEmbedder(dimension: dimension), file: nil)
        for id in ids {
            if let text = try? await notes.peek(id).text { await semantic.add(id, text: text) }
        }
        // M50.F3: the graph step and the properties read as Ask About Notes runs them.
        let index = NoteIndex()
        await index.build(root: corpus, notes: try await notes.scan())
        let sources = NotesRetrieval.Sources(
            sections: sections, semantic: semantic, notes: ids,
            neighbourhood: { await index.neighbourhood(of: $0) }, properties: { await index.allProperties },
            text: { id in (try? await notes.peek(id))?.text }
        )
        var retrieval: [Double] = []
        var embedding: [Double] = []
        for _ in 0..<5 {
            for question in Self.questions {
                let start = ContinuousClock.now
                let passages = await NotesRetrieval.passages(for: question, from: sources, rules: rules, room: 6000) { id in (try? await notes.peek(id))?.text }
                retrieval.append((ContinuousClock.now - start) / .milliseconds(1))
                XCTAssertFalse(passages.isEmpty, question)
                let embedded = ContinuousClock.now
                _ = try model.vector(for: question)
                embedding.append((ContinuousClock.now - embedded) / .milliseconds(1))
            }
        }
        func p95(_ values: [Double]) -> Double { values.sorted()[Int((Double(values.count) * 0.95).rounded(.up)) - 1] }
        try write([
            "metric": "Retrieval for a question, 5,000-note corpus",
            "value": p95(retrieval) + p95(embedding),
            "unit": "ms",
            "stat": "p95",
            "note": "retrieval \(Int(p95(retrieval).rounded())) ms p95 plus the on-device model's question vector \(Int(p95(embedding).rounded())) ms p95",
            "detail": ["questions": retrieval.count, "retrievalP95Ms": p95(retrieval), "retrievalP50Ms": retrieval.sorted()[retrieval.count / 2], "embeddingP95Ms": p95(embedding), "dimension": dimension, "notes": ids.count],
        ], to: "retrieval.json", in: output)
    }

    /// Patterns the way a search field takes them, each reading every note's text (M24.191).
    static let patterns: [String] = ["/\\d{4}-\\d{2}/", "/oat milk/", "/re(lease|lay)/", "/^#+ /", "/[a-z]+ing\\b/", "/xyzzy/"]

    @MainActor
    private func indexedCorpus(_ corpus: URL) throws -> [IndexedNote] {
        var notes: [IndexedNote] = []
        let built = expectation(description: "index built")
        Task { @MainActor in
            let metas = try await NoteStore(root: corpus).scan()
            let index = NoteIndex()
            await index.build(root: corpus, notes: metas)
            notes = await index.snapshot
            built.fulfill()
        }
        wait(for: [built], timeout: 120)
        XCTAssertEqual(notes.count, 5000)
        return notes
    }

    @MainActor
    func testSearchPerKeystroke() throws {
        let (corpus, output) = try environment()
        let notes = try indexedCorpus(corpus)
        var samples: [Double] = []
        measure(metrics: [XCTClockMetric()]) {
            var core = SearchCore(notes: notes)
            for query in Self.queries {
                let start = ContinuousClock.now
                _ = core.search(query)
                samples.append((ContinuousClock.now - start) / .milliseconds(1))
            }
        }
        try write([
            "metric": "Search per keystroke, 5,000-note corpus, 50 MB",
            "value": PerfStats.percentile(samples, 95) ?? -1,
            "unit": "ms",
            "stat": "p95",
            "detail": ["queries": Self.queries.count, "samples": samples.count, "p50": PerfStats.percentile(samples, 50) ?? -1, "max": samples.max() ?? -1],
        ], to: "search.json", in: output)
    }

    /// Each pattern ten times. A pattern query never narrows to the last one's matches, so every
    /// run reads the whole corpus.
    @MainActor
    func testPatternSearch() throws {
        let (corpus, output) = try environment()
        var core = SearchCore(notes: try indexedCorpus(corpus))
        var samples: [Double] = []
        var found: [String: Int] = [:]
        var slowest: [String: Double] = [:]
        for _ in 0..<10 {
            for pattern in Self.patterns {
                let start = ContinuousClock.now
                let answer = core.answer(pattern)
                let elapsed = (ContinuousClock.now - start) / .milliseconds(1)
                samples.append(elapsed)
                slowest[pattern] = max(slowest[pattern] ?? 0, elapsed)
                XCTAssertNil(answer.problem, pattern)
                found[pattern] = answer.notes.count
            }
        }
        XCTAssertEqual(found["/xyzzy/"], 0)
        XCTAssertGreaterThan(found["/oat milk/"] ?? 0, 0)
        try write([
            "metric": "Pattern search, 5,000-note corpus, 50 MB",
            "value": PerfStats.percentile(samples, 95) ?? -1,
            "unit": "ms",
            "stat": "p95",
            "detail": ["patterns": Self.patterns.count, "samples": samples.count, "p50": PerfStats.percentile(samples, 50) ?? -1, "max": samples.max() ?? -1, "found": found, "slowest": slowest],
        ], to: "pattern-search.json", in: output)
    }
}

/// Records the longest gap between ticks of a 10 ms timer on the main queue.
@MainActor final class MainQueueGaps {
    private let timer = DispatchSource.makeTimerSource(queue: .main)
    private var last = ContinuousClock.now
    private var longest = 0.0

    init() {
        timer.schedule(deadline: .now(), repeating: .milliseconds(10))
        timer.setEventHandler { [unowned self] in
            MainActor.assumeIsolated {
                let now = ContinuousClock.now
                longest = max(longest, (now - last) / .milliseconds(1))
                last = now
            }
        }
        timer.resume()
    }

    func stop() -> Double {
        timer.cancel()
        return longest
    }
}
