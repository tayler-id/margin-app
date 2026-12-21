import Darwin
import Foundation
import XCTest
@testable import Margin

/// The file safety invariants from docs/SPEC.md, one named test or group per invariant.
final class FileSafetyTests: XCTestCase {
    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("FileSafetyTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    private func put(_ name: String, _ bytes: [UInt8]) throws -> NoteID {
        try Data(bytes).write(to: root.appendingPathComponent(name))
        return NoteID(relativePath: name)
    }

    private func bytes(_ name: String) throws -> [UInt8] {
        [UInt8](try Data(contentsOf: root.appendingPathComponent(name)))
    }

    // MARK: 1. Never write a file the user did not change

    func testInvariant1_SavingTheTextThatWasReadWritesNothing() async throws {
        let id = try put("Same.md", Array("same\r\n".utf8))
        let url = root.appendingPathComponent("Same.md")
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_000)], ofItemAtPath: url.path)
        let store = NoteStore(root: root)
        let note = try await store.read(id)
        let outcome = try await store.write(id, text: note.text, version: 1)
        XCTAssertEqual(outcome, .unchanged)
        let modified = try FileManager.default.attributesOfItem(atPath: url.path)[.modificationDate] as? Date
        XCTAssertEqual(modified, Date(timeIntervalSince1970: 1_000))
    }

    // MARK: 2. Round trip is byte-exact

    func testInvariant2_TypingAndDeletingACharacterLeavesTheBytesIdentical() async throws {
        let original: [UInt8] = [0xEF, 0xBB, 0xBF] + Array("Cafe\u{301}\r\nline two\r\n".utf8)
        let id = try put("Round.md", original)
        let store = NoteStore(root: root)
        let note = try await store.read(id)
        _ = try await store.write(id, text: note.text + "x", version: 1)
        _ = try await store.write(id, text: note.text, version: 2)
        XCTAssertEqual(try bytes("Round.md"), original)
    }

    /// Swift's == treats "e" plus U+0301 and "é" as equal. The user still changed the bytes.
    func testInvariant2_AnEditThatOnlyChangesNormalizationIsWritten() async throws {
        let id = try put("Cafe.md", Array("cafe\u{301}\n".utf8))
        let store = NoteStore(root: root)
        _ = try await store.read(id)
        let outcome = try await store.write(id, text: "caf\u{E9}\n", version: 1)
        XCTAssertEqual(try bytes("Cafe.md"), Array("caf\u{E9}\n".utf8))
        XCTAssertEqual(outcome, .written(TextCodec.digest(Data("caf\u{E9}\n".utf8))))
    }

    func testInvariant2_EncodeWritesEachShapeBack() {
        XCTAssertEqual([UInt8](TextCodec.encode("a\nb\n", as: TextShape(encoding: .utf8, hasBOM: false, lineEnding: .lf, endsWithNewline: true))), Array("a\nb\n".utf8))
        XCTAssertEqual([UInt8](TextCodec.encode("a\nb", as: TextShape(encoding: .utf8, hasBOM: true, lineEnding: .crlf, endsWithNewline: false))), [0xEF, 0xBB, 0xBF, 0x61, 0x0D, 0x0A, 0x62])
        XCTAssertEqual([UInt8](TextCodec.encode("a\n", as: TextShape(encoding: .utf8, hasBOM: false, lineEnding: .cr, endsWithNewline: true))), [0x61, 0x0D])
        XCTAssertEqual([UInt8](TextCodec.encode("a\n", as: TextShape(encoding: .utf16LittleEndian, hasBOM: true, lineEnding: .crlf, endsWithNewline: true))), [0xFF, 0xFE, 0x61, 0x00, 0x0D, 0x00, 0x0A, 0x00])
        XCTAssertEqual([UInt8](TextCodec.encode("📝", as: TextShape(encoding: .utf16BigEndian, hasBOM: true, lineEnding: .lf, endsWithNewline: false))), [0xFE, 0xFF, 0xD8, 0x3D, 0xDC, 0xDD])
    }

    /// Generates 600 files from a fixed seed across every encoding, BOM and line ending, with
    /// decomposed and composed accents, emoji, CJK, blank lines, empty files and missing
    /// trailing newlines, and checks that decode then encode gives back the exact bytes.
    func testInvariant2_RoundTripIsByteExactOverGeneratedFiles() {
        var random = SeededRandom(seed: 0x4D617267)
        let pieces = ["plain words", "Cafe\u{301}", "Caf\u{E9}", "📝 notes", "日本語のメモ", "", "  indented", "- [ ] task", "tab\there", "ﬁ ligature", "Å vs A\u{30A}"]
        let shapes: [(TextEncoding, Bool)] = [(.utf8, false), (.utf8, true), (.utf16LittleEndian, true), (.utf16BigEndian, true)]
        let endings: [String] = ["\n", "\r\n", "\r"]
        for index in 0..<600 {
            let (encoding, bom) = shapes[Int(random.next() % UInt64(shapes.count))]
            let ending = endings[Int(random.next() % UInt64(endings.count))]
            let lines = (0..<Int(random.next() % 6)).map { _ in pieces[Int(random.next() % UInt64(pieces.count))] }
            var text = lines.joined(separator: ending)
            if !lines.isEmpty && random.next() % 2 == 0 { text += ending }
            let original = Self.bytes(of: text, encoding: encoding, bom: bom)
            let decoded = TextCodec.decode(original)
            let written = TextCodec.encode(decoded.text, as: decoded.shape)
            if written != original {
                XCTFail("file \(index) did not round trip: \(Array(original).prefix(24)) became \(Array(written).prefix(24))")
                return
            }
        }
    }

    // MARK: 4. Writes are atomic and keep metadata

    func testInvariant4_AWriteReplacesTheFileAndKeepsCreationDateTagsAndExtendedAttributes() async throws {
        let id = try put("Meta.md", Array("before\n".utf8))
        var url = root.appendingPathComponent("Meta.md")
        let created = Date(timeIntervalSince1970: 1_600_000_000)
        try FileManager.default.setAttributes([.creationDate: created], ofItemAtPath: url.path)
        var values = URLResourceValues()
        values.tagNames = ["Margin"]
        try url.setResourceValues(values)
        XCTAssertEqual(setxattr(url.path, "com.tayler.margin.test", "kept", 4, 0, 0), 0)

        let store = NoteStore(root: root)
        _ = try await store.read(id)
        let outcome = try await store.write(id, text: "after\n", version: 1)

        XCTAssertEqual(outcome, .written(TextCodec.digest(Data("after\n".utf8))))
        XCTAssertEqual(try bytes("Meta.md"), Array("after\n".utf8))
        url.removeAllCachedResourceValues()
        XCTAssertEqual(try url.resourceValues(forKeys: [.tagNamesKey]).tagNames, ["Margin"])
        XCTAssertEqual(try FileManager.default.attributesOfItem(atPath: url.path)[.creationDate] as? Date, created)
        var buffer = [UInt8](repeating: 0, count: 16)
        let length = getxattr(url.path, "com.tayler.margin.test", &buffer, buffer.count, 0, 0)
        XCTAssertEqual(String(decoding: buffer.prefix(max(length, 0)), as: UTF8.self), "kept")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).sorted(), ["Meta.md"], "no temporary file is left behind")
    }

    /// A write that truncates the note and rewrites it in place keeps the inode, creation date,
    /// tags and xattrs too, so the test above cannot tell it apart. A replace puts a new file at
    /// the path, and goes through a coordinator that asks presenters to step aside first.
    func testInvariant4_AWriteSwapsInANewFileThroughTheCoordinator() async throws {
        let id = try put("Swap.md", Array("before\n".utf8))
        let url = root.appendingPathComponent("Swap.md")
        let inode = { try FileManager.default.attributesOfItem(atPath: url.path)[.systemFileNumber] as? Int }
        let before = try inode()
        let presenter = NotePresenter(url: url.resolvingSymlinksInPath())
        NSFileCoordinator.addFilePresenter(presenter)
        defer { NSFileCoordinator.removeFilePresenter(presenter) }

        let store = NoteStore(root: root)
        _ = try await store.read(id)
        _ = try await store.write(id, text: "after\n", version: 1)

        XCTAssertEqual(try bytes("Swap.md"), Array("after\n".utf8))
        XCTAssertNotEqual(try inode(), before, "the path holds a new file, not the old one rewritten")
        XCTAssertEqual(presenter.relinquishedToWriter, 1, "the write was coordinated")
    }

    func testInvariant4_ANewNoteIsWrittenEvenWithNoFileYet() async throws {
        let outcome = try await NoteStore(root: root).write(NoteID(relativePath: "Fresh.md"), text: "new\n", version: 1)
        XCTAssertEqual(outcome, .written(TextCodec.digest(Data("new\n".utf8))))
        XCTAssertEqual(try bytes("Fresh.md"), Array("new\n".utf8))
    }

    // MARK: 7. Snapshots

    func testInvariant7_AWriteSnapshotsThePreviousDiskVersionAndAnUnchangedSaveDoesNot() async throws {
        let id = try put("Snap.md", Array("first\n".utf8))
        let snapshots = SnapshotStore(root: root.appendingPathComponent(".snapshots"))
        let store = NoteStore(root: root, snapshots: snapshots)
        let note = try await store.read(id)
        _ = try await store.write(id, text: note.text, version: 1)
        XCTAssertEqual(try snapshots.snapshots(of: id).count, 0, "an unchanged save keeps no snapshot")
        _ = try await store.write(id, text: "second\n", version: 2)
        let kept = try snapshots.snapshots(of: id)
        XCTAssertEqual(kept.count, 1)
        XCTAssertEqual(try Data(contentsOf: try XCTUnwrap(kept.first)), Data("first\n".utf8))
        XCTAssertEqual(try bytes("Snap.md"), Array("second\n".utf8))
    }

    func testInvariant7_ANewNoteHasNothingToSnapshot() async throws {
        let snapshots = SnapshotStore(root: root.appendingPathComponent(".snapshots"))
        _ = try await NoteStore(root: root, snapshots: snapshots).write(NoteID(relativePath: "New.md"), text: "hi\n", version: 1)
        XCTAssertEqual(try snapshots.snapshots(of: NoteID(relativePath: "New.md")).count, 0)
    }

    // MARK: Versions and encodings on save

    func testAnOlderVersionIsRefusedAfterANewerOneWasWritten() async throws {
        let id = try put("Versions.md", Array("v0\n".utf8))
        let store = NoteStore(root: root)
        _ = try await store.read(id)
        _ = try await store.write(id, text: "v2\n", version: 2)
        let outcome = try await store.write(id, text: "v1\n", version: 1)
        XCTAssertEqual(outcome, .stale)
        XCTAssertEqual(try bytes("Versions.md"), Array("v2\n".utf8))
    }

    func testInvariant8_AnEditedUTF16NoteSavesAsUTF16WithItsLineEndings() async throws {
        let id = try put("Wide.md", [0xFF, 0xFE, 0x61, 0x00, 0x0D, 0x00, 0x0A, 0x00])
        let store = NoteStore(root: root)
        _ = try await store.read(id)
        _ = try await store.write(id, text: "ab\n", version: 1)
        XCTAssertEqual(try bytes("Wide.md"), [0xFF, 0xFE, 0x61, 0x00, 0x62, 0x00, 0x0D, 0x00, 0x0A, 0x00])
    }

    func testInvariant8_AReadOnlyNoteIsNeverWritten() async throws {
        let id = try put("Latin1.md", [0x63, 0x61, 0x66, 0xE9])
        let store = NoteStore(root: root)
        _ = try await store.read(id)
        let outcome = try await store.write(id, text: "changed", version: 1)
        XCTAssertEqual(outcome, .readOnly)
        XCTAssertEqual(try bytes("Latin1.md"), [0x63, 0x61, 0x66, 0xE9])
    }

    private static func bytes(of text: String, encoding: TextEncoding, bom: Bool) -> Data {
        switch encoding {
        case .utf8: return Data((bom ? [0xEF, 0xBB, 0xBF] : []) + Array(text.utf8))
        case .utf16LittleEndian: return Data([0xFF, 0xFE] + text.utf16.flatMap { [UInt8($0 & 0xFF), UInt8($0 >> 8)] })
        case .utf16BigEndian: return Data([0xFE, 0xFF] + text.utf16.flatMap { [UInt8($0 >> 8), UInt8($0 & 0xFF)] })
        }
    }
}

/// SplitMix64, so the property test generates the same files on every run.
struct SeededRandom {
    private var state: UInt64
    init(seed: UInt64) { state = seed }
    mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
}

/// Watches one note the way another app would, and counts the times a writer asked it to step aside.
final class NotePresenter: NSObject, NSFilePresenter, @unchecked Sendable {
    let presentedItemURL: URL?
    let presentedItemOperationQueue = OperationQueue()
    private let lock = NSLock()
    private var count = 0

    init(url: URL) {
        presentedItemURL = url
    }

    var relinquishedToWriter: Int { lock.withLock { count } }

    func relinquishPresentedItem(toWriter writer: @escaping @Sendable ((@Sendable () -> Void)?) -> Void) {
        lock.withLock { count += 1 }
        writer(nil)
    }
}
