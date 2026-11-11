import Foundation
import XCTest
@testable import Margin

/// M16.1: the links each note writes, what they name, and which notes link to which.
final class LinkGraphTests: XCTestCase {
    private func meta(_ path: String) -> NoteMeta {
        let name = (path as NSString).lastPathComponent
        let folder = (path as NSString).deletingLastPathComponent
        return NoteMeta(id: NoteID(relativePath: path), title: (name as NSString).deletingPathExtension, folder: folder, modified: Date(timeIntervalSince1970: 0), size: 0)
    }

    func testTheScanFindsEachLinkWithItsKindTargetAndLineAndNoneInCode() {
        let text = """
        # Plan
        See [[Budget]], [[Ideas#Pricing|the pricing]] and ![[map.png|300]].
        A [link](Journal/Day%201.md#Morning), an ![image](attachments/a%20b.png), <https://x.y> and [web](https://example.com).
        `[[Not a link]]` and `[no](code.md)`
        ```
        [[Fenced]] [also](fenced.md)
        ```
        [angled](<Some Note.md>) and [titled](Other.md "Title") and [[Spec/API]]
        """
        XCTAssertEqual(LinkScan.links(in: text), [
            RawLink(kind: .wikilink, target: "Budget", line: 1),
            RawLink(kind: .wikilink, target: "Ideas#Pricing", line: 1),
            RawLink(kind: .embed, target: "map.png", line: 1),
            RawLink(kind: .markdown, target: "Journal/Day%201.md#Morning", line: 2),
            RawLink(kind: .image, target: "attachments/a%20b.png", line: 2),
            RawLink(kind: .markdown, target: "https://example.com", line: 2),
            RawLink(kind: .markdown, target: "Some Note.md", line: 7),
            RawLink(kind: .markdown, target: "Other.md", line: 7),
            RawLink(kind: .wikilink, target: "Spec/API", line: 7),
        ])
        XCTAssertEqual(LinkScan.links(in: "No links at all.\n"), [])
    }

    func testTheResolverNamesWhatLinkRouteNamesForEachKindOfTarget() {
        let notes = ["Budget.md", "Ideas.md", "Archive/Ideas.md", "Spec/API.md", "Deep/Spec/API.md", "Café.md", "Journal/Day 1.md", "readme.MD", "Zeta/Deep/Plan.md", "Alpha/Plan.md", "Zeta/Notes/Plan.md"].map(meta)
        let resolver = LinkResolver(notes: notes)
        // "Notes/Plan" is found by the path it ends with, and "Plan" by title, where the shallower note wins.
        XCTAssertEqual(resolver.wikilink("Notes/Plan"), NoteID(relativePath: "Zeta/Notes/Plan.md"))
        XCTAssertEqual(resolver.wikilink("Plan"), NoteID(relativePath: "Alpha/Plan.md"))
        for target in ["Budget", "budget", "Ideas", "Archive/Ideas", "Spec/API", "API", "Café", "Cafe\u{301}", "Day 1", "Journal/Day 1.md", "readme", "Missing", "Ideas#Pricing", " Budget ", "", "#Pricing", "Notes/Plan", "Plan", "Deep/Plan"] {
            XCTAssertEqual(resolver.wikilink(target), LinkRoute.wikilink(target, among: notes), target)
        }
    }

    func testTheGraphKnowsWhatEachNoteLinksToAndWhichNotesLinkToIt() {
        let a = meta("A.md"), b = meta("Folder/B.md"), c = meta("C.md")
        let graph = LinkGraph(notes: [
            (a, LinkScan.links(in: "[[B]] and [[B#Part]] and [c](C.md) and [[Ghost]] and [[A]]\n![x](pic.png) and [w](https://example.com) and ![[map.png|300]]")),
            (b, LinkScan.links(in: "back to [A](../A.md#Top)")),
            (c, []),
        ])
        XCTAssertEqual(graph.outgoing(of: a.id), [
            LinkRef(target: .note(b.id), line: 0, kind: .wikilink),
            LinkRef(target: .heading(b.id, "Part"), line: 0, kind: .wikilink),
            LinkRef(target: .note(c.id), line: 0, kind: .markdown),
            LinkRef(target: .missing("Ghost"), line: 0, kind: .wikilink),
            LinkRef(target: .note(a.id), line: 0, kind: .wikilink),
            LinkRef(target: .file("pic.png"), line: 1, kind: .image),
            LinkRef(target: .external(URL(string: "https://example.com")!), line: 1, kind: .markdown),
            LinkRef(target: .file("map.png"), line: 1, kind: .embed),
        ])
        XCTAssertEqual(graph.outgoing(of: b.id), [LinkRef(target: .heading(a.id, "Top"), line: 0, kind: .markdown)])
        XCTAssertEqual(graph.backlinks(to: b.id), [a.id])
        XCTAssertEqual(graph.backlinks(to: a.id), [b.id], "a note's link to itself does not count")
        XCTAssertEqual(graph.backlinks(to: c.id), [a.id])

        var changed = graph
        changed.update(meta("Ghost.md"), links: [])
        XCTAssertEqual(changed.backlinks(to: NoteID(relativePath: "Ghost.md")), [a.id], "a note added later takes the links that named it")
        changed.remove(b.id)
        XCTAssertEqual(changed.backlinks(to: a.id), [])
        XCTAssertEqual(changed.outgoing(of: a.id).first, LinkRef(target: .missing("B"), line: 0, kind: .wikilink))
        changed.update(c, links: LinkScan.links(in: "[[A]]"))
        XCTAssertEqual(changed.backlinks(to: a.id), [c.id])
    }

    /// Any order of creates, edits and deletes leaves the graph a fresh build of the same notes gives.
    /// M16.F5: a delivery of many notes resolves every link once, not once per note, and leaves the
    /// graph a fresh build gives.
    func testADeliveryOfNotesResolvesEveryLinkOnce() {
        let base = (0..<50).map { (meta: meta("Note \($0).md"), links: LinkScan.links(in: "[[Note \(($0 + 1) % 50)]]")) }
        let fresh = (0..<2000).map { (meta: meta("New/Fresh \($0).md"), links: LinkScan.links(in: "[[Note 1]] [[Fresh \($0 + 1)]]")) }
        var graph = LinkGraph(notes: base)
        let before = graph.resolutions
        graph.update(fresh)
        graph.remove((0..<1000).map { NoteID(relativePath: "New/Fresh \($0).md") })
        XCTAssertEqual(graph.resolutions - before, 2, "one for the notes that came and one for those that went")
        XCTAssertEqual(graph, LinkGraph(notes: base + fresh.dropFirst(1000)))
    }

    func testSeededChangesLeaveTheGraphAFreshBuildGives() {
        let names = ["A", "B", "C", "Folder/D", "Folder/E", "Deep/Folder/F", "G"]
        let targets = names.map { "[[\($0)]]" } + ["[[D]]", "[[F#Part]]", "[x](A.md)", "[y](../B.md)", "[[Nowhere]]", "![p](pic.png)"]
        var seed: UInt64 = 42
        func next(_ below: Int) -> Int {
            seed = seed &* 6364136223846793005 &+ 1442695040888963407
            return Int((seed >> 33) % UInt64(below))
        }
        var notes: [NoteID: (meta: NoteMeta, links: [RawLink])] = [:]
        var graph = LinkGraph()
        for step in 0..<400 {
            let name = names[next(names.count)] + ".md"
            if next(5) == 0, notes[NoteID(relativePath: name)] != nil {
                notes[NoteID(relativePath: name)] = nil
                graph.remove(NoteID(relativePath: name))
            } else {
                let text = (0..<next(4)).map { _ in targets[next(targets.count)] }.joined(separator: "\n")
                let entry = (meta(name), LinkScan.links(in: text))
                notes[entry.0.id] = entry
                graph.update(entry.0, links: entry.1)
            }
            let fresh = LinkGraph(notes: Array(notes.values))
            XCTAssertEqual(graph, fresh, "step \(step)")
            for id in notes.keys { XCTAssertEqual(graph.outgoing(of: id), fresh.outgoing(of: id), "step \(step) \(id.relativePath)") }
            if graph != fresh { return }
        }
    }

    /// The index fills the graph from the same read that builds it, and a note it cannot read on a
    /// later build keeps the links it had, as it keeps its text.
    func testTheIndexBuildFillsTheGraphFromTheSameRead() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("LinkGraphTests-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Folder"), withIntermediateDirectories: true)
        let files = ["A.md": "[[B]] and [c](C.md)\n", "Folder/B.md": "back to [[A]]\n", "C.md": "no links\n"]
        for (path, text) in files { try Data(text.utf8).write(to: root.appendingPathComponent(path)) }
        let metas = files.keys.sorted().map(meta)
        let index = NoteIndex()
        await index.build(root: root, notes: metas)
        let fresh = LinkGraph(notes: metas.map { ($0, LinkScan.links(in: files[$0.id.relativePath] ?? "")) })
        let built = await index.links
        XCTAssertEqual(built, fresh)
        let backToA = await index.backlinks(to: NoteID(relativePath: "A.md"))
        XCTAssertEqual(backToA, [NoteID(relativePath: "Folder/B.md")])
        try FileManager.default.removeItem(at: root.appendingPathComponent("A.md"))
        await index.build(root: root, notes: metas)
        let toB = await index.backlinks(to: NoteID(relativePath: "Folder/B.md"))
        XCTAssertEqual(toB, [NoteID(relativePath: "A.md")], "A could not be read, and keeps its link to B")
    }
}
