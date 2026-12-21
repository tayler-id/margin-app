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

    /// M24.51: a missing file that a backup holds names the backup, and nothing else does.
    func testAMissingFileThatABackupHoldsNamesTheBackup() {
        let open = meta("Journal/Day.md")
        let text = "![p](../attachments/pier.png) ![q](../attachments/never.png) [[Ghost]] ![[attachments/pier.png]]\n"
        let graph = LinkGraph(notes: [(open, LinkScan.links(in: text))])
        let held = HealthBackup(name: "2026-11-14 10.30.00", at: "2026-11-14T10:30:00Z", path: "attachments/pier.png")
        var asked: [String] = []
        let issues = NoteHealth.issues(in: graph.resolved(of: open.id), fileExists: { _ in false }, headings: { _ in nil }, backup: { path in
            asked.append(path)
            return path == "attachments/pier.png" ? held : nil
        })
        XCTAssertEqual(issues, [
            HealthIssue(kind: .missingFile, line: 0, target: "../attachments/pier.png", backup: held),
            HealthIssue(kind: .missingFile, line: 0, target: "../attachments/never.png"),
            HealthIssue(kind: .missingNote, line: 0, target: "Ghost"),
            HealthIssue(kind: .missingFile, line: 0, target: "attachments/pier.png", backup: held),
        ])
        XCTAssertEqual(asked, ["attachments/pier.png", "attachments/never.png", "attachments/pier.png"])
    }

    private struct IDCase: Decodable {
        let name: String
        let headings: [String]
        let ids: [String]
    }

    private struct IDFixtures: Decodable { let cases: [IDCase] }

    /// M16.F3: web/src/flavors/heading-ids.test.ts renders the same file through the preview, so
    /// native's ids and the preview's agree on each case.
    func testHeadingIDsAreThePreviewsOnEveryFixture() throws {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("web/src/flavors/heading-ids-fixtures.json")
        let cases = try JSONDecoder().decode(IDFixtures.self, from: Data(contentsOf: file)).cases
        XCTAssertEqual(cases.count, 10)
        for one in cases { XCTAssertEqual(HeadingID.ids(of: one.headings), one.ids, one.name) }
    }

    /// M16.F3: a link names a heading as written or by the id the preview gives it, numbered for a
    /// repeat. The headings are as the index keeps them since M16.F4, folded, each its text alone.
    /// AppModelTests reads them through the real index.
    func testALinkNamesAHeadingAsWrittenOrByThePreviewsIDNumberedForARepeat() {
        let open = meta("A.md"), plan = meta("Plan.md")
        let text = """
        [[Plan#Launch dates]] [a](Plan.md#launch-dates) [b](Plan.md#intro) [c](Plan.md#intro-1) [[Plan#intro-2]]
        [d](Plan.md#intro-3) [e](Plan.md#qa--final) [f](Plan.md#launch%20dates) [[Plan#Q&A]] [g](Plan.md#CAFE-menu) [h](Plan.md#%20)
        """
        let graph = LinkGraph(notes: [(open, LinkScan.links(in: text)), (plan, [])])
        // "!!!" has no id, which a fragment of one space must not be taken for.
        let headings: [NoteID: [String]] = [plan.id: ["launch dates", "intro", "q&a | final", "intro", "intro", "cafe menu", "!!!"]]
        let issues = NoteHealth.issues(in: graph.resolved(of: open.id), fileExists: { _ in true }) { headings[$0] }
        XCTAssertEqual(issues, [
            HealthIssue(kind: .missingHeading, line: 1, target: "Plan.md#intro-3"),
            HealthIssue(kind: .missingHeading, line: 1, target: "Plan#Q&A"),
            HealthIssue(kind: .missingHeading, line: 1, target: "Plan.md#%20"),
        ])
    }

    func testANoteWhoseLinksAllLeadSomewhereHasNoIssues() {
        let open = meta("A.md")
        let graph = LinkGraph(notes: [(open, LinkScan.links(in: "[[B]] and [web](https://x.y)")), (meta("B.md"), [])])
        XCTAssertEqual(NoteHealth.issues(in: graph.resolved(of: open.id), fileExists: { _ in false }) { _ in [] }, [])
    }
}
