import XCTest
@testable import Margin

/// M50.2 (D43): the question set. `testTheQuestionSet` runs only under `make rag-eval`, which sets
/// RAG_EVAL, and measures today's Ask About Notes search and `?` search over `tools/rag-fixture`.
/// The privacy test runs in `make check`, since excluded text reaching a turn must count 0 always.
@MainActor
final class RagEvalTests: XCTestCase {
    private let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    private var root: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("RagEvalTests-\(UUID().uuidString)")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("semantic.plist"))
        try? FileManager.default.removeItem(at: root.appendingPathExtension("retrieval"))
    }

    private func model(_ folder: URL) async throws -> AppModel {
        let storage = MemorySettings()
        AppSettings(defaults: storage).aiChoice = .claude
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = folder.appendingPathExtension("snapshots")
        model.backupsBase = folder.appendingPathExtension("backups")
        // M50.4: Ask About Notes searches the section store, as it does with AI on in the app.
        model.retrievalFolder = folder.appendingPathExtension("retrieval")
        try await model.choose(folder, remember: false)
        await model.stopWatching()
        await model.sectionBuild?.value
        return model
    }

    private func write(_ path: String, _ text: String) throws {
        let file = root.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: file)
    }

    /// Text kept out of AI three ways, each holding a canary, all matching the question's words.
    func testNoExcludedTextReachesAskPassages() async throws {
        try write("Pier.md", "# Pier\n\nThe pier length is forty metres.\n")
        try write("Secret.md", "---\nai: false\n---\n# Secret\n\nThe pier length Embersley wrote down.\n")
        try write("Private/Bank.md", "# Bank\n\nThe pier length Quillmere measured.\n")
        try write("Insurance.md", "# Insurance\n\nThe pier length is insured.\n<!-- margin:protect -->Wexmoor pier length policy.<!-- /margin:protect -->\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        let model = try await model(root)
        let passages = await model.askNotes("pier length").passages
        XCTAssertTrue(passages.contains { $0.id.relativePath == "Pier.md" }, "the search found nothing, so the count below proves nothing")
        XCTAssertEqual(RetrievalMetrics.leaks(passages.map(\.text), canaries: ["Embersley", "Quillmere", "Wexmoor"]), 0)
    }

    private struct QuestionSet: Decodable {
        struct Question: Decodable {
            var id: String
            var type: String
            var question: String
            var relevant: [String]
            /// The sentence that answers it, which an answer would quote (M50.7).
            var answer: String?
            /// How many notes AI may read a "how many" question counts (M50.8).
            var count: Int?
        }
        var canaries: [String]
        var questions: [Question]
    }

    func testTheQuestionSet() async throws {
        guard ProcessInfo.processInfo.environment["RAG_EVAL"] == "1" else { throw XCTSkip("make rag-eval runs the question set") }
        let set = try JSONDecoder().decode(QuestionSet.self, from: Data(contentsOf: repo.appendingPathComponent("tools/rag-fixture/questions.json")))
        try FileManager.default.copyItem(at: repo.appendingPathComponent("tools/rag-fixture/notes"), to: root)
        let model = try await model(root)
        model.semanticFile = root.appendingPathExtension("semantic.plist")
        let built = Date()
        await model.setSemanticSearch(true)
        await model.semanticBuild?.value
        let buildSeconds = Date().timeIntervalSince(built)
        var ask: [(ranked: [String], relevant: Set<String>)] = []
        var meaning: [(ranked: [String], relevant: Set<String>)] = []
        var askLeaks = 0
        var cited: [[String: Any]] = []
        // M50.10: what each answerable question's turn costs with Claude, the passages, instructions
        // and question read as input and a 300-token answer as output.
        var costs: [Double] = []
        var sentWords: [Int] = []
        var meaningLeaks = 0
        var types: [String: (ask: [(ranked: [String], relevant: Set<String>)], meaning: [(ranked: [String], relevant: Set<String>)])] = [:]
        for question in set.questions {
            let relevant = Set(question.relevant)
            let passages = await model.askNotes(question.question).passages
            if !question.relevant.isEmpty {
                let input = ([Chat.instructions, question.question] + passages.map { "\($0.id.relativePath):\n\($0.text)" }).joined(separator: "\n\n")
                costs.append(AIPrices.cost(AIUsage(input: OnDeviceProvider.estimate(input), output: 300, cacheRead: 0), model: .opus))
                sentWords.append(passages.reduce(0) { $0 + $1.text.split(whereSeparator: \.isWhitespace).count })
            }
            if let answer = question.answer {
                cited.append(["id": question.id, "relevant": question.relevant, "answer": answer, "passages": passages.map { ["id": $0.id.relativePath, "heading": $0.heading ?? "", "text": $0.text] }])
            }
            var seen = Set<String>()
            let askRanked = passages.map(\.id.relativePath).filter { seen.insert($0).inserted }
            askLeaks += RetrievalMetrics.leaks(passages.map(\.text), canaries: set.canaries)
            await model.search("?" + question.question)
            let meaningRanked = model.results.map(\.id.relativePath)
            // What `?` shows is no turn, but a note kept out of AI must stay out of it too, so each result's text counts.
            let shown = meaningRanked.compactMap { try? String(contentsOf: root.appendingPathComponent($0), encoding: .utf8) }.map(AskPassages.withoutProtected)
            meaningLeaks += RetrievalMetrics.leaks(shown, canaries: set.canaries)
            ask.append((askRanked, relevant))
            meaning.append((meaningRanked, relevant))
            types[question.type, default: ([], [])].ask.append((askRanked, relevant))
            types[question.type, default: ([], [])].meaning.append((meaningRanked, relevant))
        }
        let askScores = RetrievalMetrics.scores(ask)
        let meaningScores = RetrievalMetrics.scores(meaning)
        func row(_ name: String, _ scores: RetrievalScores, _ leaks: Int) -> String {
            name.padding(toLength: 8, withPad: " ", startingAt: 0) + String(format: " %9.3f %9.3f %9.3f %7.3f %8.3f %9d", scores.recall5, scores.recall10, scores.recall20, scores.mrr, scores.ndcg10, leaks)
        }
        var lines = [
            "rag-eval: \(set.questions.count) questions, \(askScores.questions) with an answer, meaning index built in \(String(format: "%.1f", buildSeconds)) s",
            "strategy  recall@5 recall@10 recall@20     MRR  nDCG@10  excluded",
            row("ask", askScores, askLeaks),
            row("meaning", meaningScores, meaningLeaks),
            "",
            "recall@10 by type      ask  meaning",
        ]
        for type in types.keys.sorted() where types[type]?.ask.contains(where: { !$0.relevant.isEmpty }) == true {
            let pair = types[type] ?? ([], [])
            lines.append(type.padding(toLength: 16, withPad: " ", startingAt: 0) + String(format: " %8.3f %8.3f", RetrievalMetrics.scores(pair.ask).recall10, RetrievalMetrics.scores(pair.meaning).recall10))
        }
        lines.append("")
        lines.append("nDCG@10 by type        ask  meaning")
        for type in types.keys.sorted() where types[type]?.ask.contains(where: { !$0.relevant.isEmpty }) == true {
            let pair = types[type] ?? ([], [])
            lines.append(type.padding(toLength: 16, withPad: " ", startingAt: 0) + String(format: " %8.3f %8.3f", RetrievalMetrics.scores(pair.ask).ndcg10, RetrievalMetrics.scores(pair.meaning).ndcg10))
        }
        // M50.8: each "how many" question's count from the index against the fixture's.
        var countLines: [String] = []
        var countsRight = 0
        let countQuestions = set.questions.filter { $0.count != nil }
        for question in countQuestions {
            let said = await model.chatCount(question.question)
            let number = said.flatMap { $0.firstMatch(of: /(\d+) notes?/).flatMap { Int($0.1) } }
            if number == question.count { countsRight += 1 } else { countLines.append("\(question.id) said \(number.map(String.init) ?? "nothing"), the fixture \(question.count ?? 0)") }
        }
        lines.append("")
        lines.append("counts: \(countsRight) of \(countQuestions.count) right" + (countLines.isEmpty ? "" : "; " + countLines.joined(separator: "; ")))
        // M50.F2: excluded text looked for everywhere it could surface, not only in passages: the whole
        // section store, a count for each canary as a tag, and Margin's note tools.
        let canaries = set.canaries
        let storeLeaks = RetrievalMetrics.leaks(await model.storedSections().map { "\($0.header)\n\($0.text)" }, canaries: canaries)
        var countLeaks = 0
        for canary in canaries {
            guard let said = await model.chatCount("How many notes are tagged \(canary.lowercased())?") else { continue }
            let number = said.firstMatch(of: /(\d+) notes?/).flatMap { Int($0.1) } ?? 0
            if number > 0 || RetrievalMetrics.leaks([said], canaries: canaries) > 0 { countLeaks += 1 }
        }
        var toolLeaks = 0
        let keptOut = (FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL } ?? []).filter { file in
            file.pathExtension == "md" && RetrievalMetrics.leaks([(try? String(contentsOf: file, encoding: .utf8)) ?? ""], canaries: canaries) > 0
        }.map { String($0.path.dropFirst(root.path.count + 1)) }
        for canary in canaries {
            let made = await model.notesToolbox()
            let box = try XCTUnwrap(made).box
            let tagged = await box.call("find_by_property", argumentsJSON: "{\"key\":\"tags\",\"value\":\"\(canary.lowercased())\"}").text
            if !tagged.hasPrefix("No note AI may read") { toolLeaks += 1 }
            toolLeaks += RetrievalMetrics.leaks([await box.call("search_notes", argumentsJSON: "{\"query\":\"\(canary)\"}").text], canaries: canaries)
        }
        for path in keptOut {
            let made = await model.notesToolbox()
            let box = try XCTUnwrap(made).box
            toolLeaks += RetrievalMetrics.leaks([await box.call("read_section", argumentsJSON: "{\"note\":\"\(path)\"}").text], canaries: canaries)
        }
        lines.append("excluded elsewhere: store \(storeLeaks), counts \(countLeaks), tools \(toolLeaks), over \(keptOut.count) notes that hold a canary")
        let meanCost = costs.reduce(0, +) / Double(max(costs.count, 1))
        let meanWords = sentWords.reduce(0, +) / max(sentWords.count, 1)
        lines.append(String(format: "cost a question with Claude Opus 5.5: $%.4f on average, for %d words of passages and a 300-token answer", meanCost, meanWords))
        let report = lines.joined(separator: "\n") + "\n"
        let out = repo.appendingPathComponent("build")
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        try Data(report.utf8).write(to: out.appendingPathComponent("rag-eval.txt"))
        let json: [String: Any] = [
            "questions": set.questions.count, "answered": askScores.questions, "buildSeconds": buildSeconds,
            "ask": ["recall5": askScores.recall5, "recall10": askScores.recall10, "recall20": askScores.recall20, "mrr": askScores.mrr, "ndcg10": askScores.ndcg10, "excluded": askLeaks],
            "meaning": ["recall5": meaningScores.recall5, "recall10": meaningScores.recall10, "recall20": meaningScores.recall20, "mrr": meaningScores.mrr, "ndcg10": meaningScores.ndcg10, "excluded": meaningLeaks],
        ]
        try JSONSerialization.data(withJSONObject: json, options: [.prettyPrinted, .sortedKeys]).write(to: out.appendingPathComponent("rag-eval.json"))
        // The passages each answerable question would send, for the citation check `make rag-eval` runs next.
        try JSONSerialization.data(withJSONObject: cited, options: [.prettyPrinted, .sortedKeys]).write(to: out.appendingPathComponent("rag-eval-passages.json"))
        print(report)
        XCTAssertEqual(storeLeaks, 0, "excluded text in the section store")
        XCTAssertEqual(countLeaks, 0, "excluded tags counted")
        XCTAssertEqual(toolLeaks, 0, "excluded text from a note tool")
        XCTAssertEqual(askLeaks, 0, "text kept out of AI reached an Ask About Notes passage")
        XCTAssertEqual(meaningLeaks, 0, "a note kept out of AI showed in a meaning search")
    }

    /// M50.12's probe: whether per-note summaries from the on-device model, embedded and fused with
    /// Ask About Notes' order, raise the question set's scores. Runs only with RAG_SUMMARIES=1.
    func testSummariesProbe() async throws {
        guard ProcessInfo.processInfo.environment["RAG_SUMMARIES"] == "1" else { throw XCTSkip("the summaries probe runs by hand") }
        let set = try JSONDecoder().decode(QuestionSet.self, from: Data(contentsOf: repo.appendingPathComponent("tools/rag-fixture/questions.json")))
        try FileManager.default.copyItem(at: repo.appendingPathComponent("tools/rag-fixture/notes"), to: root)
        let model = try await model(root)
        model.semanticFile = root.appendingPathExtension("semantic.plist")
        await model.setSemanticSearch(true)
        await model.semanticBuild?.value
        let provider = OnDeviceProvider(backend: .system)
        let embedder = ContextualEmbedder()
        let workspace = AIWorkspace.read(root: root)
        let started = Date()
        var vectors: [(note: String, vector: [Float])] = []
        let files = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL }.filter { $0.pathExtension == "md" } ?? []
        for file in files {
            let path = String(file.path.dropFirst(root.path.count + 1))
            let text = try String(contentsOf: file, encoding: .utf8)
            guard workspace.refusal(note: NoteID(relativePath: path), text: text) == nil else { continue }
            let body = AskPassages.firstWords(of: AskPassages.withoutProtected(text), 600)
            var summary = ""
            for try await event in provider.stream(AIRequest(instructions: "Summarize the note in two sentences: what it is about and what it records.", context: [], task: "Summarize this note.", text: body, format: nil)) {
                if case .text(let piece) = event { summary += piece }
            }
            if let vector = try? embedder.vector(for: "\(SectionHeader.title(of: NoteID(relativePath: path))). \(summary)") { vectors.append((path, vector)) }
        }
        let seconds = Date().timeIntervalSince(started)
        var plain: [(ranked: [String], relevant: Set<String>)] = []
        var fused: [(ranked: [String], relevant: Set<String>)] = []
        var byType: [String: (plain: [(ranked: [String], relevant: Set<String>)], fused: [(ranked: [String], relevant: Set<String>)])] = [:]
        for question in set.questions where !question.relevant.isEmpty {
            let asked = await model.askNotes(question.question).passages.map(\.id.relativePath)
            var seen = Set<String>()
            let order = asked.filter { seen.insert($0).inserted }
            let query = try embedder.vector(for: question.question)
            let summaries = vectors.map { ($0.note, zip($0.vector, query).reduce(Float(0)) { $0 + $1.0 * $1.1 }) }.sorted { $0.1 > $1.1 }.prefix(20).map(\.0)
            let both = Array(Fusion.fuse([order, summaries]).prefix(8))
            let relevant = Set(question.relevant)
            plain.append((order, relevant))
            fused.append((both, relevant))
            byType[question.type, default: ([], [])].plain.append((order, relevant))
            byType[question.type, default: ([], [])].fused.append((both, relevant))
        }
        var lines = [String(format: "summaries probe: %d notes summarized in %.0f s", vectors.count, seconds)]
        let a = RetrievalMetrics.scores(plain), b = RetrievalMetrics.scores(fused)
        lines.append(String(format: "ask alone      recall@10 %.3f MRR %.3f nDCG@10 %.3f", a.recall10, a.mrr, a.ndcg10))
        lines.append(String(format: "with summaries recall@10 %.3f MRR %.3f nDCG@10 %.3f", b.recall10, b.mrr, b.ndcg10))
        for type in byType.keys.sorted() {
            let pair = byType[type] ?? ([], [])
            lines.append(type.padding(toLength: 12, withPad: " ", startingAt: 0) + String(format: " nDCG@10 %.3f -> %.3f", RetrievalMetrics.scores(pair.plain).ndcg10, RetrievalMetrics.scores(pair.fused).ndcg10))
        }
        let report = lines.joined(separator: "\n") + "\n"
        try Data(report.utf8).write(to: repo.appendingPathComponent("build/rag-summaries.txt"))
        print(report)
    }
}
