import PDFKit
import WebKit
import XCTest
@testable import Margin

/// M24.597: each note in `tools/pdf-ua-notes/` as a Tagged PDF, from the built editor page in a web
/// view that is in no window, through the real model and the real drawing. `make pdf-ua` runs this
/// with `PDF_UA_OUT` naming a folder, keeps each PDF there, and gives them to veraPDF's PDF/UA-1
/// profile. Without it the PDFs go to a temp folder, and the checks here are the same.
@MainActor
final class PDFUAPageTests: XCTestCase {
    private var root: URL!
    private var out: URL!
    private var kept = false
    private var host: EditorHost!
    private var model: AppModel!

    override func setUp() async throws {
        let notes = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("tools/pdf-ua-notes")
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PDFUAPageTests-\(UUID().uuidString)")
        try FileManager.default.copyItem(at: notes, to: root)
        if let folder = ProcessInfo.processInfo.environment["PDF_UA_OUT"], !folder.isEmpty {
            out = URL(fileURLWithPath: folder)
            kept = true
        } else {
            out = root.appendingPathExtension("out")
        }
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: web.appendingPathComponent("index.html").path), "the test host holds the built page")
        host = EditorHost(webRoot: web)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PDFUAPageTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        model.today = { Date(timeIntervalSince1970: 1_795_262_400) }
        host.onSave = { [model] save in await model?.save(save) ?? SaveResult(outcome: .failed) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        for url in [root, root?.appendingPathExtension("snapshots"), kept ? nil : out] {
            if let url { try? FileManager.default.removeItem(at: url) }
        }
    }

    /// The note `name` as Export… writes its Tagged PDF, kept in `out` and read back.
    private func exported(_ name: String) async throws -> (structure: PDFStructure, pages: PDFDocument) {
        await model.open(NoteID(relativePath: "\(name).md"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "\(name).md"))
        let data = try await model.noteTaggedPDF(title: name)
        let file = out.appendingPathComponent("\(name).pdf")
        try data.write(to: file, options: .atomic)
        return (try XCTUnwrap(PDFStructure.read(file)), try XCTUnwrap(PDFDocument(data: data)))
    }

    /// An element and what it holds, as nested types, such as `P(Span Link Span)`.
    private func shape(_ element: PDFStructure.Element) -> String {
        element.children.isEmpty ? element.type : "\(element.type)(\(element.children.map(shape).joined(separator: " ")))"
    }

    private func all(_ element: PDFStructure.Element) -> [PDFStructure.Element] {
        [element] + element.children.flatMap(all)
    }

    func testAShortNoteIsAHeadingAndAParagraphWithItsLink() async throws {
        let (read, pages) = try await exported("Short")
        XCTAssertTrue(read.marked)
        XCTAssertEqual(read.title, "Short")
        XCTAssertEqual(shape(try XCTUnwrap(read.root)), "Document(H1 P(Span Link Span))")
        XCTAssertEqual(pages.pageCount, 1)
        XCTAssertEqual(read.annotations.map { $0.map(\.contents) }, [["link"]])
        XCTAssertTrue(read.metadata?.contains("<pdfuaid:part>1</pdfuaid:part>") == true, read.metadata ?? "no metadata")
    }

    func testTheHarbourPlanHoldsEachKindOfBlockUnderACoverWithItsHeaderAndFooter() async throws {
        let (read, pages) = try await exported("Harbour plan")
        let root = try XCTUnwrap(read.root)
        XCTAssertEqual(read.title, "Harbour plan")
        XCTAssertEqual(read.lang, "en")
        XCTAssertEqual(root.children.prefix(3).map(\.type), ["H1", "P", "H2"])
        // The first paragraph's words are tagged run by run, since it holds a link and French, and a line's end starts a new run.
        let first = root.children[1].children.map(\.type)
        XCTAssertEqual(first.filter { $0 == "Link" }, ["Link"])
        XCTAssertEqual(Set(first), ["Span", "Link"])
        XCTAssertEqual(Set(all(root).map(\.type)), ["Document", "H1", "H2", "H3", "P", "Span", "Link", "L", "LI", "Lbl", "LBody", "Table", "TR", "TH", "TD", "Caption", "Figure", "BlockQuote", "Code", "Formula"])
        XCTAssertEqual(all(root).filter { $0.type == "Figure" }.map(\.alt), ["A map of the north pier", "The lamp room door"])
        XCTAssertEqual(all(root).compactMap(\.lang), ["fr"])
        XCTAssertEqual(all(root).filter { $0.type == "Formula" }.map(\.alt), ["\\sum_{k=1}^{n} k = \\frac{n(n+1)}{2}"])
        // A list inside a list inside a list. The second inner item is words and then a list, with no paragraph around the words.
        let lists = root.children.filter { $0.type == "L" }
        XCTAssertEqual(shape(try XCTUnwrap(lists.first)), "L(LI(Lbl LBody(P L(LI(Lbl LBody(P)) LI(Lbl LBody(P L(LI(Lbl LBody(P)))))))) LI(Lbl LBody(P)) LI(Lbl LBody(P(Span Link Span))) LI(Lbl LBody(P)) LI(Lbl LBody(P)))")
        XCTAssertTrue(pages.page(at: 1)?.string?.contains("2. Then the south pier.") == true, pages.page(at: 1)?.string ?? "no text")
        XCTAssertTrue(read.metadata?.contains("<pdfuaid:part>1</pdfuaid:part>") == true, read.metadata ?? "no metadata")
        XCTAssertGreaterThanOrEqual(pages.pageCount, 3)
        XCTAssertTrue(pages.page(at: 0)?.string?.contains("Ana Lima") == true, "the cover names its author")
        for index in 1..<pages.pageCount {
            let text = try XCTUnwrap(pages.page(at: index)?.string)
            XCTAssertTrue(text.contains("Harbour plan"), "page \(index + 1) has its header")
            XCTAssertTrue(text.contains("\(index) / \(pages.pageCount - 1)"), "page \(index + 1) has its footer")
        }
    }

    func testANoteInSpanishSaysSoAndMarksItsEnglishWords() async throws {
        let (read, pages) = try await exported("Notas del puerto")
        let root = try XCTUnwrap(read.root)
        XCTAssertEqual(read.title, "Notas del puerto")
        XCTAssertEqual(read.lang, "es")
        XCTAssertEqual(root.children.map(\.type), ["H1", "P", "H2", "L", "Table", "Code"])
        XCTAssertEqual(all(root).compactMap(\.lang), ["en"])
        XCTAssertTrue(pages.page(at: 0)?.string?.contains("Página 1") == true)
        XCTAssertTrue(read.metadata?.contains("<pdfuaid:part>1</pdfuaid:part>") == true, read.metadata ?? "no metadata")
    }
}
