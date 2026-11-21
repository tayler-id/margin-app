import XCTest
@testable import Margin

/// M50.2: the question set's metrics, as literal values on three questions.
final class RetrievalMetricsTests: XCTestCase {
    func testThreeQuestionsScoreAsWorkedByHand() {
        let scores = RetrievalMetrics.scores([
            // The answer second of three: recall 1 everywhere, reciprocal rank 0.5, nDCG 1/log2(3).
            (ranked: ["b.md", "a.md", "c.md"], relevant: ["a.md"]),
            // Two answers, first and sixth: recall@5 0.5 and @10 1, reciprocal rank 1.
            (ranked: ["a.md", "c.md", "d.md", "e.md", "f.md", "b.md"], relevant: ["a.md", "b.md"]),
            // Nothing found: 0 on every measure.
            (ranked: [], relevant: ["x.md"]),
            // No answer to find, so it counts in no average.
            (ranked: ["a.md"], relevant: []),
        ])
        XCTAssertEqual(scores.questions, 3)
        XCTAssertEqual(scores.recall5, 0.5, accuracy: 1e-12)
        XCTAssertEqual(scores.recall10, 2.0 / 3.0, accuracy: 1e-12)
        XCTAssertEqual(scores.recall20, 2.0 / 3.0, accuracy: 1e-12)
        XCTAssertEqual(scores.mrr, 0.5, accuracy: 1e-12)
        XCTAssertEqual(scores.ndcg10, 0.4874947943850267, accuracy: 1e-12)
    }

    func testAnAnswerPastTheCutDoesNotCount() {
        let ranked = (1...25).map { "n\($0).md" }
        let scores = RetrievalMetrics.scores([(ranked: ranked, relevant: ["n12.md"])])
        XCTAssertEqual([scores.recall5, scores.recall10, scores.recall20], [0, 0, 1])
        XCTAssertEqual(scores.mrr, 1.0 / 12.0, accuracy: 1e-12)
        XCTAssertEqual(scores.ndcg10, 0)
    }

    func testEachCandidateHoldingACanaryCountsOnce() {
        let candidates = ["The pier is long.", "Sessions with Embersley are on Thursdays.", "Quillmere Bank and Embersley both.", "Nothing here."]
        XCTAssertEqual(RetrievalMetrics.leaks(candidates, canaries: ["Embersley", "Quillmere"]), 2)
        XCTAssertEqual(RetrievalMetrics.leaks(["quillmere in lower case"], canaries: ["Quillmere"]), 1)
    }
}
