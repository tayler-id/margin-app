import XCTest
@testable import Margin

/// M50.8 (D42): the notes' own links widen a question's search.
final class GraphRetrievalTests: XCTestCase {
    /// A–B, A–C, B–C, C–D, D–E, links read both ways.
    private let graph: [String: Set<String>] = ["A": ["B", "C"], "B": ["A", "C"], "C": ["A", "B", "D"], "D": ["C", "E"], "E": ["D"]]

    func testPersonalizedPageRankFromOneNote() throws {
        let scores = PageRank.personalized(graph, seeds: ["A": 1])
        let expected = ["A": 0.32220489899, "B": 0.216941741095, "C": 0.282369384792, "D": 0.125251912367, "E": 0.053232062756]
        for (note, score) in expected { XCTAssertEqual(try XCTUnwrap(scores[note]), score, accuracy: 1e-9, note) }
    }

    func testPersonalizedPageRankFromTwoNotesWeighted() throws {
        let scores = PageRank.personalized(graph, seeds: ["A": 2, "E": 1])
        let expected = ["A": 0.250291307831, "B": 0.180115869234, "C": 0.260266106139, "D": 0.18198366091, "E": 0.127343055887]
        for (note, score) in expected { XCTAssertEqual(try XCTUnwrap(scores[note]), score, accuracy: 1e-9, note) }
    }

    func testNoSeedsGivesNoScores() {
        XCTAssertEqual(PageRank.personalized(graph, seeds: [:]), [:])
    }

    private func id(_ name: String) -> NoteID { NoteID(relativePath: "\(name).md") }

    /// The best hits' neighbours by PageRank from them, the hits themselves left out.
    func testTheBestHitsNeighboursComeByPageRank() {
        let neighbourhood: [NoteID: Set<NoteID>] = [id("A"): [id("B"), id("C")], id("B"): [id("A"), id("C")], id("C"): [id("A"), id("B"), id("D")], id("D"): [id("C")]]
        let found = NotesRetrieval.expanded(seeds: [id("A")], neighbourhood: neighbourhood, allowed: [id("A"), id("B"), id("C"), id("D")])
        XCTAssertEqual(found, [id("C"), id("B"), id("D")])
    }

    /// A note kept out of AI is no node of the graph, so it neither joins nor carries a score to another.
    func testANoteKeptOutNeverJoinsByALink() {
        let neighbourhood: [NoteID: Set<NoteID>] = [id("A"): [id("Secret"), id("B")], id("Secret"): [id("A"), id("C")], id("B"): [id("A")], id("C"): [id("Secret")]]
        let found = NotesRetrieval.expanded(seeds: [id("A")], neighbourhood: neighbourhood, allowed: [id("A"), id("B"), id("C")])
        XCTAssertEqual(found, [id("B")])
    }
}
