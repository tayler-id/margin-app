import AppKit
import XCTest
@testable import Margin

/// M41.7: Describe Image, as the model checks an image before it goes and runs Claude on it.
@MainActor
final class DescribeImageTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!
    private let storage = MemorySettings()
    private let note = NoteID(relativePath: "Trip/Pier.md")
    private var log: URL!

    override func setUp() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("DescribeImageTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes")
        log = base.appendingPathComponent("ai-log.jsonl")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Trip/attachments"), withIntermediateDirectories: true)
        try Data("# Pier\n\n![](attachments/lamp.png)\n".utf8).write(to: root.appendingPathComponent("Trip/Pier.md"))
        try Data("---\nai: false\n---\n# Private\n\n![](Trip/attachments/lamp.png)\n".utf8).write(to: root.appendingPathComponent("Private.md"))
        try png(width: 280, height: 56, to: root.appendingPathComponent("Trip/attachments/lamp.png"))
        try png(width: 28, height: 28, to: base.appendingPathComponent("outside.png"))
        AppSettings(defaults: storage).aiChoice = .claude
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        model.aiLog = AILog(file: log)
        model.aiNow = { Date(timeIntervalSince1970: 1_794_657_600) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root.deletingLastPathComponent())
    }

    private func png(width: Int, height: Int, to file: URL) throws {
        let context = try XCTUnwrap(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(red: 0.8, green: 0.6, blue: 0.2, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        try XCTUnwrap(NSBitmapImageRep(cgImage: try XCTUnwrap(context.makeImage())).representation(using: .png, properties: [:])).write(to: file)
    }

    private func reply(_ events: [AIEvent]) {
        model.aiProvider = { FakeProvider(events: events) }
    }

    /// What the Send bar shows: the file's name, its bytes, and the visual tokens Claude reads it as, 10 by 2 for 280 by 56 pixels.
    func testTheImageToDescribeNamesItsFileBytesAndTokens() async throws {
        let bytes = try XCTUnwrap(FileManager.default.attributesOfItem(atPath: root.appendingPathComponent("Trip/attachments/lamp.png").path)[.size] as? Int)
        let plan = await model.imageToDescribe(note: note, path: "attachments/lamp.png")
        XCTAssertEqual(plan, ImageToDescribe(name: "lamp.png", bytes: bytes, tokens: 20))
    }

    /// Nothing goes without Claude chosen, from a note kept out of AI, or for a file Claude does not take.
    func testAnImageThatCannotGoSaysWhy() async throws {
        let problem = { (path: String, id: NoteID) async in await self.model.imageToDescribe(note: id, path: path).problem }
        let outside = await problem("../../outside.png", note)
        let notImage = await problem("../Private.md", note)
        let missing = await problem("attachments/gone.png", note)
        let keptOut = await problem("Trip/attachments/lamp.png", NoteID(relativePath: "Private.md"))
        XCTAssertEqual(outside, "Describe Image sends only images in the notes folder.")
        XCTAssertEqual(notImage, "Describe Image sends PNG, JPEG, GIF and WebP images.")
        XCTAssertEqual(missing, "Margin has no file at attachments/gone.png.")
        XCTAssertEqual(keptOut, "This note says ai: false, so it stays out of AI.")
        let held = root.appendingPathComponent("Trip/attachments/lamp.png").standardizedFileURL.path
        model.isDataless = { $0.standardizedFileURL.path == held }
        let downloading = await problem("attachments/lamp.png", note)
        XCTAssertEqual(downloading, "lamp.png is still downloading from iCloud.")
        model.isDataless = { _ in false }
        try Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] + [UInt8](repeating: 0, count: ImageDescription.largest)).write(to: root.appendingPathComponent("Trip/attachments/big.png"))
        let big = await problem("attachments/big.png", note)
        XCTAssertEqual(big, "big.png is larger than 7.5 MB, the most Margin can send to Claude.")
        AppSettings(defaults: storage).aiChoice = .onDevice
        let onDevice = await problem("attachments/lamp.png", note)
        XCTAssertEqual(onDevice, "Describe Image needs Claude. Choose Claude in Settings, AI.")
    }

    /// Claude's recorded reply fills the alt text and caption, and the run is logged with no words of its own.
    func testTheReplyGivesTheAltTextAndCaptionAndTheRunIsLogged() async throws {
        reply([.text("{\"alt\": \"A brass lamp on the north pier\","), .text(" \"caption\": \"The north lamp at dusk\"}"), .finished(.done, AIUsage(input: 1240, output: 38, cacheRead: 0))])
        let described = await model.describeImage(note: note, path: "attachments/lamp.png")
        XCTAssertEqual(described, ImageDescribed(alt: "A brass lamp on the north pier", caption: "The north lamp at dusk"))
        let line = (try? String(contentsOf: log, encoding: .utf8)) ?? ""
        let lines = line.split(separator: "\n")
        XCTAssertEqual(lines.count, 1, "one run, one line")
        let entry = try JSONDecoder().decode(AILogEntry.self, from: Data(try XCTUnwrap(lines.first).utf8))
        XCTAssertEqual(entry.scope, .image)
        XCTAssertEqual(entry.provider, "claude")
        XCTAssertEqual([entry.input, entry.output], [1240, 38])
        XCTAssertEqual(entry.finish, .done)
        XCTAssertFalse(line.contains("brass"), "the log holds no words of the reply")
    }

    func testAFailedOrUnreadableReplySaysWhy() async throws {
        reply([.finished(.failed("Claude is busy. Try again soon."), nil)])
        let busy = await model.describeImage(note: note, path: "attachments/lamp.png")
        XCTAssertEqual(busy, ImageDescribed(problem: "Claude is busy. Try again soon."))
        reply([.text("A brass lamp."), .finished(.done, AIUsage(input: 1240, output: 4, cacheRead: 0))])
        let prose = await model.describeImage(note: note, path: "attachments/lamp.png")
        XCTAssertEqual(prose, ImageDescribed(problem: "Claude's reply was not an alt text and a caption."))
        AppSettings(defaults: storage).aiChoice = .onDevice
        let onDevice = await model.describeImage(note: note, path: "attachments/lamp.png")
        XCTAssertEqual(onDevice, ImageDescribed(problem: "Describe Image needs Claude. Choose Claude in Settings, AI."))
    }
}
