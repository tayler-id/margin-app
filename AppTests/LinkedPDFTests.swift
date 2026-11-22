import AppKit
import XCTest
@testable import Margin

/// M50.11: the pages of each PDF a note links are sections of that note, cited as the note and the page.
@MainActor
final class LinkedPDFTests: XCTestCase {
    private var base: URL!
    private var root: URL { base.appendingPathComponent("Notes") }
    private var retrieval: URL { base.appendingPathComponent("Retrieval") }
    private let storage = MemorySettings()

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("LinkedPDFTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    /// A PDF whose pages each hold one line of text, as PDFKit reads it back.
    private func pdf(_ name: String, _ pages: [String]) throws {
        var box = CGRect(x: 0, y: 0, width: 600, height: 450)
        let context = try XCTUnwrap(CGContext(root.appendingPathComponent(name) as CFURL, mediaBox: &box, nil))
        for page in pages {
            context.beginPDFPage(nil)
            NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
            (page as NSString).draw(at: NSPoint(x: 40, y: 380), withAttributes: [.font: NSFont.systemFont(ofSize: 18), .foregroundColor: NSColor.black])
            NSGraphicsContext.current = nil
            context.endPDFPage()
        }
        context.closePDF()
    }

    private func model() async throws -> AppModel {
        AppSettings(defaults: storage).aiChoice = .onDevice
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = retrieval
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.sectionBuild?.value
        return model
    }

    func testAQuestionFindsThePageOfAPDFANoteLinks() async throws {
        try write("Harbour.md", "# Harbour\n\nSee the [survey report](Report.pdf).\n")
        try write("Kitchen.md", "# Kitchen\n\nBread rises overnight.\n")
        try pdf("Report.pdf", ["The cover of the survey.", "The tide gauge was calibrated in 2019."])
        let model = try await model()
        let found = await model.chatFind("When was the tide gauge calibrated?", earlier: [])
        XCTAssertEqual(found.first, ChatPassage(note: "Harbour.md", heading: "Report.pdf, page 2", hash: "36968a5789de53be71a4ad907361e64c58684f9896db17e9b6b30caa42294aae", words: 7))
    }

    /// Secret.md is the only note that links Private.pdf, and it says ai: false.
    func testAPDFLinkedOnlyFromANoteKeptOutStaysOut() async throws {
        try write("Harbour.md", "# Harbour\n\nThe account is not here.\n")
        try write("Secret.md", "---\nai: false\n---\n# Secret\n\n![[Private.pdf]]\n")
        try pdf("Private.pdf", ["Quillmere holds the account."])
        let model = try await model()
        let found = await model.chatFind("Who holds the account at Quillmere?", earlier: []).map(\.note)
        XCTAssertEqual(found, ["Harbour.md"])
        let stored = await model.storedSections().map(\.text).joined()
        XCTAssertFalse(stored.contains("Quillmere"))
        let files = try FileManager.default.contentsOfDirectory(at: retrieval, includingPropertiesForKeys: nil)
        XCTAssertFalse(try files.contains { try Data(contentsOf: $0).range(of: Data("quillm".utf8)) != nil || Data(contentsOf: $0).range(of: Data("Quillmere".utf8)) != nil })
    }

    func testAPDFOutsideTheNotesFolderIsNotRead() async throws {
        let outside = base.appendingPathComponent("Outside.pdf")
        var box = CGRect(x: 0, y: 0, width: 600, height: 450)
        let context = try XCTUnwrap(CGContext(outside as CFURL, mediaBox: &box, nil))
        context.beginPDFPage(nil)
        NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
        ("Pellinore keeps the keys." as NSString).draw(at: NSPoint(x: 40, y: 380), withAttributes: [.font: NSFont.systemFont(ofSize: 18)])
        NSGraphicsContext.current = nil
        context.endPDFPage()
        context.closePDF()
        // A link out of the folder is already missing, so the PDF comes in by a symbolic link inside it.
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("Keys.pdf"), withDestinationURL: outside)
        try write("Harbour.md", "# Harbour\n\nSee [the keys](Keys.pdf).\n")
        let model = try await model()
        let stored = await model.storedSections().map(\.text).joined()
        XCTAssertFalse(stored.contains("Pellinore"))
    }

    /// The note's text stays the same, and the PDF's size and date change, so the next fill cuts it again.
    func testAChangedPDFIsReadAgainOnTheNextFill() async throws {
        try write("Harbour.md", "# Harbour\n\nSee the [survey report](Report.pdf).\n")
        try pdf("Report.pdf", ["The tide gauge was calibrated in 2019."])
        let model = try await model()
        try pdf("Report.pdf", ["The gauge was calibrated again in 2026."])
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSinceNow: 60)], ofItemAtPath: root.appendingPathComponent("Report.pdf").path)
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Report.pdf").path], rescan: true))
        await model.sectionBuild?.value
        let stored = await model.storedSections().map(\.text)
        XCTAssertTrue(stored.contains("The gauge was calibrated again in 2026."), "\(stored)")
    }

    /// A note the rules keep out never has its PDFs opened, let alone read with Vision.
    func testANoteKeptOutHasNoPDFRead() async throws {
        final class Asked: @unchecked Sendable {
            private let lock = NSLock()
            private var notes: [String] = []
            func add(_ note: String) { lock.withLock { notes.append(note) } }
            var all: [String] { lock.withLock { notes } }
        }
        let asked = Asked()
        let store = try SectionStore(file: retrieval.appendingPathComponent("asked.sqlite")) { note, _, _ in
            asked.add(note.relativePath)
            return []
        }
        let texts = ["Secret.md": "---\nai: false\n---\n![[Private.pdf]]\n", "Harbour.md": "![[Report.pdf]]\n"]
        await store.fill(texts.keys.sorted().map(NoteID.init(relativePath:)), rules: AIWorkspace()) { texts[$0.relativePath] }
        XCTAssertEqual(asked.all, ["Harbour.md"])
    }

    // M50.F2: a link inside a protected passage, and a PDF in a folder the rules exclude, are not read.
    func testAPDFLinkedFromInsideAProtectedPassageIsNotRead() async throws {
        try write("Alarm.md", "# Alarm\n\nThe alarm.\n<!-- margin:protect -->See [the manual](Manual.pdf).<!-- /margin:protect -->\n")
        try pdf("Manual.pdf", ["Pellinore keeps the alarm keys."])
        let model = try await model()
        let stored = await model.storedSections().map(\.text).joined()
        XCTAssertFalse(stored.contains("Pellinore"), stored)
    }

    func testAPDFInAFolderTheRulesExcludeIsNotRead() async throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        try write("Letter.md", "# Letter\n\nSee [the statement](Private/Statement.pdf).\n")
        try pdf("Private/Statement.pdf", ["Quillmere holds the balance."])
        let model = try await model()
        let stored = await model.storedSections().map(\.text).joined()
        XCTAssertFalse(stored.contains("Quillmere"), stored)
    }

    /// M50.F3: the page cache keeps the 64 files read last.
    func testThePageCacheKeepsTheFilesReadLast() async throws {
        let cache = LinkedPDFPages()
        for number in 1...70 {
            let file = root.appendingPathComponent("\(number).pdf")
            try pdf("\(number).pdf", ["Page of \(number)."])
            _ = await cache.read(file, stamp: "1", scan: false)
        }
        let kept = await cache.count
        XCTAssertEqual(kept, 64)
    }

    /// M50.F3: a scanned page waits for its own pass, so a question never waits for Vision.
    func testAScannedPageIsReadInALaterPass() async throws {
        try write("Survey.md", "# Survey\n\nSee [the scan](Scan.pdf).\n")
        var box = CGRect(x: 0, y: 0, width: 600, height: 450)
        let context = try XCTUnwrap(CGContext(root.appendingPathComponent("Scan.pdf") as CFURL, mediaBox: &box, nil))
        context.beginPDFPage(nil)
        NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
        ("Typed page." as NSString).draw(at: NSPoint(x: 40, y: 380), withAttributes: [.font: NSFont.systemFont(ofSize: 18)])
        NSGraphicsContext.current = nil
        context.endPDFPage()
        context.beginPDFPage(nil)
        let image = try XCTUnwrap(CGContext(data: nil, width: 1200, height: 900, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        image.setFillColor(CGColor(gray: 1, alpha: 1))
        image.fill(CGRect(x: 0, y: 0, width: 1200, height: 900))
        NSGraphicsContext.current = NSGraphicsContext(cgContext: image, flipped: false)
        ("Harbour scan notes" as NSString).draw(at: NSPoint(x: 80, y: 600), withAttributes: [.font: NSFont.systemFont(ofSize: 64), .foregroundColor: NSColor.black])
        NSGraphicsContext.current = nil
        context.draw(try XCTUnwrap(image.makeImage()), in: box)
        context.endPDFPage()
        context.closePDF()
        let model = try await model()
        let first = await model.storedSections().map(\.text).joined(separator: "\n")
        XCTAssertTrue(first.contains("Typed page."), first)
        XCTAssertFalse(first.contains("scan notes"), first)
        await model.sectionScan?.value
        let later = await model.storedSections().map(\.text).joined(separator: "\n")
        XCTAssertTrue(later.lowercased().contains("harbour scan notes"), later)
    }
}
