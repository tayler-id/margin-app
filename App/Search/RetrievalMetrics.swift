import Foundation

/// How well a strategy ranked the notes that answer each question (M50.2, D43), averaged over the
/// questions that have an answer. Relevance is binary: a note answers or it does not.
struct RetrievalScores: Equatable, Sendable {
    var recall5: Double
    var recall10: Double
    var recall20: Double
    var mrr: Double
    var ndcg10: Double
    /// Questions with an answer, which the scores average over.
    var questions: Int
}

enum RetrievalMetrics {
    /// Recall at 5, 10 and 20, mean reciprocal rank, and nDCG at 10, the measure BEIR uses. A
    /// question with no answer, unanswerable or kept out of AI, counts in no average.
    static func scores(_ runs: [(ranked: [String], relevant: Set<String>)]) -> RetrievalScores {
        let answered = runs.filter { !$0.relevant.isEmpty }
        guard !answered.isEmpty else { return RetrievalScores(recall5: 0, recall10: 0, recall20: 0, mrr: 0, ndcg10: 0, questions: 0) }
        func mean(_ value: ((ranked: [String], relevant: Set<String>)) -> Double) -> Double {
            answered.map(value).reduce(0, +) / Double(answered.count)
        }
        func recall(_ k: Int) -> ((ranked: [String], relevant: Set<String>)) -> Double {
            { run in Double(Set(run.ranked.prefix(k)).intersection(run.relevant).count) / Double(run.relevant.count) }
        }
        return RetrievalScores(
            recall5: mean(recall(5)),
            recall10: mean(recall(10)),
            recall20: mean(recall(20)),
            mrr: mean { run in run.ranked.firstIndex(where: run.relevant.contains).map { 1 / Double($0 + 1) } ?? 0 },
            ndcg10: mean { run in
                let gain = run.ranked.prefix(10).enumerated().reduce(0.0) { sum, item in sum + (run.relevant.contains(item.element) ? 1 / log2(Double(item.offset + 2)) : 0) }
                let best = (0..<min(run.relevant.count, 10)).reduce(0.0) { sum, at in sum + 1 / log2(Double(at + 2)) }
                return gain / best
            },
            questions: answered.count
        )
    }

    /// How many candidates hold text kept out of AI, by the canary words only that text holds, in any case.
    static func leaks(_ candidates: [String], canaries: [String]) -> Int {
        candidates.filter { candidate in canaries.contains { candidate.range(of: $0, options: .caseInsensitive) != nil } }.count
    }
}
