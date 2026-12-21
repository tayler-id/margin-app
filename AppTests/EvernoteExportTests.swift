import XCTest
@testable import Margin

/// M24.111: an Evernote export read into notes, each note's content made ready for the page, and
/// the Markdown finished after it.
final class EvernoteExportTests: XCTestCase {
    private var folder = URL(fileURLWithPath: NSTemporaryDirectory())

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("EvernoteExportTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: folder)
    }

    // The MD5 of "hello" and of "world", as small hex letters.
    private let hello = "5d41402abc4b2a76b9719d911017c592"
    private let world = "7d793037a0760186574b0282f2f435e7"

    private func export(_ notes: String) throws -> URL {
        let url = folder.appendingPathComponent("Notes.enex")
        let text = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE en-export SYSTEM \"http://xml.evernote.com/pub/evernote-export4.dtd\">\n<en-export export-date=\"20261113T080000Z\" application=\"Evernote\" version=\"10.0\">\n\(notes)\n</en-export>\n"
        try Data(text.utf8).write(to: url)
        return url
    }

    private func date(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int) -> Date? {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC") ?? .current
        return calendar.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))
    }

    func testAnExportIsReadIntoItsNotesWithTheirTagsDatesAndResources() throws {
        let content = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><!DOCTYPE en-note SYSTEM \"http://xml.evernote.com/pub/enml2.dtd\"><en-note><div>Take the <b>ferry</b> &amp; go.</div><div><en-media hash=\"\(hello)\" type=\"image/png\"/></div></en-note>"
        let url = try export("""
        <note><title>Trip plan</title><content><![CDATA[\(content)]]></content><created>20260105T090700Z</created><updated>20260106T101500Z</updated><tag>travel</tag><tag>2026 plans</tag><note-attributes><author>A</author><source-url>https://example.com</source-url></note-attributes><resource><data encoding="base64">aGVs
        bG8=</data><mime>image/png</mime><width>1</width><height>1</height><resource-attributes><file-name>dot.png</file-name></resource-attributes></resource><resource><data encoding="base64">d29ybGQ=</data><mime>application/pdf</mime></resource></note>
        <note><title>Plain &amp; simple</title><content><![CDATA[<en-note><div>Just words.</div></en-note>]]></content></note>
        """)
        let scratch = folder.appendingPathComponent("scratch")
        let notes = try EvernoteExport.read(url, scratch: scratch)
        XCTAssertEqual(notes.count, 2)
        guard notes.count == 2 else { return }
        XCTAssertEqual(notes[0].title, "Trip plan")
        XCTAssertEqual(notes[0].content, content)
        XCTAssertEqual(notes[0].tags, ["travel", "2026 plans"])
        XCTAssertEqual(notes[0].created, date(2026, 1, 5, 9, 7))
        XCTAssertEqual(notes[0].updated, date(2026, 1, 6, 10, 15))
        XCTAssertEqual(notes[0].resources.map { [$0.hash, $0.mime, $0.name] }, [[hello, "image/png", "dot.png"], [world, "application/pdf", "attachment.pdf"]])
        XCTAssertEqual(try notes[0].resources.map { String(decoding: try Data(contentsOf: $0.file), as: UTF8.self) }, ["hello", "world"])
        XCTAssertEqual(notes[0].resources.map(\.file.lastPathComponent), ["dot.png", "attachment.pdf"])
        XCTAssertTrue(notes[0].resources.allSatisfy { $0.file.path.hasPrefix(scratch.path + "/") })
        XCTAssertEqual(notes[1], EvernoteNote(title: "Plain & simple", content: "<en-note><div>Just words.</div></en-note>"))
    }

    func testAResourcesNameIsOneFileNameAndAKindWithNoNameGetsOneFromItsKind() throws {
        func resource(_ mime: String, _ name: String?) -> String {
            "<resource><data encoding=\"base64\">aGVsbG8=</data><mime>\(mime)</mime>\(name.map { "<resource-attributes><file-name>\($0)</file-name></resource-attributes>" } ?? "")</resource>"
        }
        let url = try export("<note><title>T</title><content><![CDATA[<en-note/>]]></content>\(resource("image/png", "../../evil.png"))\(resource("image/jpeg", nil))\(resource("application/x-odd", nil))\(resource("text/plain", "a/b: c.txt"))\(resource("image/gif", ".."))<resource><data encoding=\"base64\">d29ybGQ=</data><mime>image/png</mime><resource-attributes><file-name>evil.png</file-name></resource-attributes></resource></note>")
        let scratch = folder.appendingPathComponent("scratch")
        let files = try EvernoteExport.read(url, scratch: scratch).first?.resources.map(\.file) ?? []
        XCTAssertEqual(files.map(\.lastPathComponent), ["evil.png", "attachment.jpg", "attachment.bin", "b- c.txt", "attachment.gif", "evil.png"])
        // Each is its own file two levels under the scratch folder, and nowhere else.
        XCTAssertEqual(Set(files.map { $0.deletingLastPathComponent().deletingLastPathComponent().path }), [scratch.path])
        // Two resources of one name are two files, each with its own bytes.
        XCTAssertEqual(try files.map { String(decoding: try Data(contentsOf: $0), as: UTF8.self) }, ["hello", "hello", "hello", "hello", "hello", "world"])
    }

    func testWhatIsNoExportIsRefusedAndAnExportWithNoNotesHasNone() throws {
        let scratch = folder.appendingPathComponent("scratch")
        let html = folder.appendingPathComponent("page.enex")
        try Data("<html><body><note><title>x</title></note></body></html>".utf8).write(to: html)
        let broken = folder.appendingPathComponent("broken.enex")
        try Data("<en-export><note><title>cut off".utf8).write(to: broken)
        for url in [html, broken, folder.appendingPathComponent("missing.enex")] {
            XCTAssertThrowsError(try EvernoteExport.read(url, scratch: scratch)) { XCTAssertEqual($0.localizedDescription, "This is not an Evernote export Margin can read.") }
        }
        XCTAssertEqual(try EvernoteExport.read(try export(""), scratch: scratch), [])
    }

    private func resource(_ hash: String, _ mime: String, _ name: String) -> EvernoteNote.Resource {
        EvernoteNote.Resource(hash: hash, mime: mime, name: name, file: folder.appendingPathComponent(name))
    }

    func testANotesContentIsMadeReadyWithItsImagesFilesToDosAndWhatCannotBeKept() {
        let content = "<?xml version=\"1.0\" encoding=\"UTF-8\"?><!DOCTYPE en-note SYSTEM \"http://xml.evernote.com/pub/enml2.dtd\">"
            + "<en-note><div>Take the <b>ferry</b>.</div><div><en-media width=\"1\" hash=\"\(hello)\" type=\"image/png\"/></div>"
            + "<div><en-media type=\"application/pdf\" hash=\"\(world)\"></en-media></div>"
            + "<div><en-todo/>Buy milk</div><div><en-todo checked=\"true\"/>Book ferry</div><div><en-todo checked=\"false\"></en-todo>Pack</div>"
            + "<div><en-crypt hint=\"h\" cipher=\"AES\" length=\"128\">c2VjcmV0</en-crypt></div>"
            + "<div><a href=\"evernote:///view/1/s1/abc/abc/\">Other note</a> and <a href=\"https://www.evernote.com/shard/s1/nl/1/abc/\">another</a> and <a href=\"https://example.com\">web</a></div>"
            + "<div><en-media hash=\"00000000000000000000000000000000\" type=\"image/png\"/></div><div><en-media hash=\"\(hello.uppercased())\" type=\"image/png\"/></div></en-note>"
        let note = EvernoteNote(title: "T", content: content, resources: [resource(hello, "image/png", "dot.png"), resource(world, "application/pdf", "plan & map.pdf"), resource("0123456789abcdef0123456789abcdef", "text/plain", "notes.txt"), resource("fedcba9876543210fedcba9876543210", "image/jpeg", "late.jpg")])
        XCTAssertEqual(EvernoteExport.html(of: note), EvernoteExport.Prepared(
            html: "<en-note><div>Take the <b>ferry</b>.</div><div><img src=\"margin-import:0\" alt=\"\"></div>"
                + "<div><a href=\"margin-file:1\">plan &amp; map.pdf</a></div>"
                + "<div>margin-todo:o:Buy milk</div><div>margin-todo:x:Book ferry</div><div>margin-todo:o:Pack</div>"
                + "<div></div>"
                + "<div><a href=\"evernote:///view/1/s1/abc/abc/\">Other note</a> and <a href=\"https://www.evernote.com/shard/s1/nl/1/abc/\">another</a> and <a href=\"https://example.com\">web</a></div>"
                + "<div></div><div><img src=\"margin-import:0\" alt=\"\"></div></en-note>"
                + "<p><a href=\"margin-file:2\">notes.txt</a></p><p><img src=\"margin-import:3\" alt=\"\"></p>",
            images: [0, 3], files: [1, 2], encrypted: 1, noteLinks: 2))
    }

    func testANoteWithNothingSpecialIsItsContentWithoutTheXMLLines() {
        XCTAssertEqual(EvernoteExport.html(of: EvernoteNote(title: "P", content: "<?xml version=\"1.0\"?>\n<!DOCTYPE en-note SYSTEM \"x\">\n<en-note><div>Just words.</div></en-note>")), EvernoteExport.Prepared(html: "<en-note><div>Just words.</div></en-note>"))
    }

    func testTheReportCountsWhatCameWhatWasNotKeptAndTheLinksThatCannotBeFollowed() {
        XCTAssertEqual(EvernoteExport.report(name: "Notes", notes: 2, images: 1, files: 3, losses: [ImportLoss(kind: .underline, places: 1), ImportLoss(kind: .color, places: 2), ImportLoss(kind: .underline, places: 2)], encrypted: 2, noteLinks: 3, unread: ["Odd one", "Other"]), """
        # Imported from Notes

        - 2 notes came in, with 1 image and 3 files in the attachments folder.
        - Not kept: fonts, sizes and layout, text color in 2 places, underline in 3 places.
        - 2 encrypted passages were left out.
        - 3 links to other Evernote notes stay as they were written. The export names no note they could go to.
        - 2 notes could not be converted: `Odd one`, `Other`

        """)
        XCTAssertEqual(EvernoteExport.report(name: "One", notes: 1, images: 0, files: 1, losses: [], encrypted: 1, noteLinks: 1, unread: ["Odd"]), """
        # Imported from One

        - 1 note came in, with 0 images and 1 file in the attachments folder.
        - Not kept: fonts, sizes and layout.
        - 1 encrypted passage was left out.
        - 1 link to another Evernote note stays as it was written. The export names no note it could go to.
        - 1 note could not be converted: `Odd`

        """)
        XCTAssertEqual(EvernoteExport.report(name: "Plain", notes: 3, images: 2, files: 0, losses: [], encrypted: 0, noteLinks: 0, unread: []), "# Imported from Plain\n\n- 3 notes came in, with 2 images and 0 files in the attachments folder.\n- Not kept: fonts, sizes and layout.\n")
        let many = EvernoteExport.report(name: "Big", notes: 0, images: 0, files: 0, losses: [], encrypted: 0, noteLinks: 0, unread: (1...12).map { "n\($0)" })
        XCTAssertEqual(many.components(separatedBy: "\n").dropLast().last, "- 12 notes could not be converted: `n1`, `n2`, `n3`, `n4`, `n5`, `n6`, `n7`, `n8`, `n9`, `n10` and 2 more")
    }

    func testTheMarkdownIsFinishedWithToDosAsTasksAndTagsInFrontMatter() {
        XCTAssertEqual(EvernoteExport.finished("Intro\n\nmargin-todo:o:Buy milk\n\nmargin-todo:x:Book ferry\n\n- margin-todo:o:in a list\n  - margin-todo:x: nested\n\nA line with margin-todo:o:one inside.", tags: []), "Intro\n\n- [ ] Buy milk\n\n- [x] Book ferry\n\n- [ ] in a list\n  - [x] nested\n\nA line with [ ] one inside.")
        XCTAssertEqual(EvernoteExport.finished("Body", tags: ["travel", "2026 plans", "say \"hi\"", "a: b"]), "---\ntags: [\"travel\", \"2026 plans\", \"say \\\"hi\\\"\", \"a: b\"]\n---\n\nBody")
        XCTAssertEqual(EvernoteExport.finished("Body", tags: []), "Body")
    }
}
