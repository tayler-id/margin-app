import Foundation
import XCTest
@testable import Margin

/// M16.3: the open note's links that lead nowhere.
final class NoteHealthTests: XCTestCase {
    private func meta(_ path: String) -> NoteMeta {
        NoteMeta(id: NoteID(relativePath: path), title: ((path as NSString).lastPathComponent as NSString).deletingPathExtension, folder: (path as NSString).deletingLastPathComponent, modified: Date(timeIntervalSince1970: 0), size: 0)
    }

    func testAMissingNoteAMissingImageAndAHeadingThatIsGoneAreEachAnIssueWithItsLine() {
        let open = meta("Journal/Day.md"), plan = meta("Plan.md")
        let text = """
        See [[Plan]], [[Plan#Pricing]] and [[Plan#Old pricing]].
        A [link](../Plan.md#launch-dates) and [[Ghost]] and [gone](Gone.md).
        ![here](../attachments/a.png) ![lost](../attachments/lost.png) ![[photos/b.png]] ![[photos/c.png|300]]
        [doc](../files/brief.pdf) and [web](https://example.com) and [[#Agenda]] and [[#Nowhere]]
        ![out](../../outside.png)
        """
        let graph = LinkGraph(notes: [(open, LinkScan.links(in: text)), (plan, [])])
        let files: Set<String> = ["attachments/a.png", "photos/b.png"]
        let headings: [NoteID: [String]] = [plan.id: ["pricing", "launch dates"], open.id: ["agenda"]]
        let issues = NoteHealth.issues(in: graph.resolved(of: open.id), fileExists: files.contains) { headings[$0] }
        XCTAssertEqual(issues, [
            HealthIssue(kind: .missingHeading, line: 0, target: "Plan#Old pricing"),
            HealthIssue(kind: .missingNote, line: 1, target: "Ghost"),
            HealthIssue(kind: .missingNote, line: 1, target: "Gone.md"),
            HealthIssue(kind: .missingFile, line: 2, target: "../attachments/lost.png"),
            HealthIssue(kind: .missingFile, line: 2, target: "photos/c.png"),
            HealthIssue(kind: .missingFile, line: 3, target: "../files/brief.pdf"),
            HealthIssue(kind: .missingHeading, line: 3, target: "#Nowhere"),
            HealthIssue(kind: .missingFile, line: 4, target: "../../outside.png"),
        ])
    }

    func testANoteWhoseLinksAllLeadSomewhereHasNoIssues() {
        let open = meta("A.md")
        let graph = LinkGraph(notes: [(open, LinkScan.links(in: "[[B]] and [web](https://x.y)")), (meta("B.md"), [])])
        XCTAssertEqual(NoteHealth.issues(in: graph.resolved(of: open.id), fileExists: { _ in false }) { _ in [] }, [])
    }
}
