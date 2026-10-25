import Foundation
import XCTest
@testable import Margin

/// A clock the tests move by hand.
final class TestClock: @unchecked Sendable {
    private let lock = NSLock()
    private var current: Date
    init(_ start: Date) { current = start }
    func now() -> Date { lock.withLock { current } }
    func advance(minutes: Double = 0, days: Double = 0) { lock.withLock { current += minutes * 60 + days * 86_400 } }
}

final class SnapshotStoreTests: XCTestCase {
    private var base: URL!
    private var clock: TestClock!
    private var snapshots: SnapshotStore!
    private let note = NoteID(relativePath: "Projects/Plan.md")

    override func setUpWithError() throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("SnapshotStoreTests-\(UUID().uuidString)")
        clock = TestClock(Date(timeIntervalSince1970: 1_761_400_000))
        snapshots = SnapshotStore(root: base.appendingPathComponent("Snapshots"), now: { [clock] in clock!.now() }, timeZone: try XCTUnwrap(TimeZone(identifier: "UTC")))
    }

    private func names(_ id: NoteID) throws -> [String] {
        try snapshots.snapshots(of: id).map(\.lastPathComponent)
    }

    func testTheFirstSaveKeepsThePreviousVersionNamedByTheClock() throws {
        let written = try snapshots.snapshotIfDue(note, previous: Data("old text\n".utf8))
        XCTAssertEqual(written?.path, base.appendingPathComponent("Snapshots/Projects/Plan.md/2025-10-25 13.46.40.md").path)
        XCTAssertEqual(try names(note), ["2025-10-25 13.46.40.md"])
        XCTAssertEqual(try String(contentsOf: try XCTUnwrap(written), encoding: .utf8), "old text\n")
    }

    func testSavesWithinTenMinutesOfTheNewestSnapshotKeepNothing() throws {
        try snapshots.snapshotIfDue(note, previous: Data("v1".utf8))
        clock.advance(minutes: 5)
        XCTAssertNil(try snapshots.snapshotIfDue(note, previous: Data("v2".utf8)))
        clock.advance(minutes: 4.9)
        XCTAssertNil(try snapshots.snapshotIfDue(note, previous: Data("v3".utf8)))
        clock.advance(minutes: 0.2)
        XCTAssertNotNil(try snapshots.snapshotIfDue(note, previous: Data("v4".utf8)))
        XCTAssertEqual(try names(note), ["2025-10-25 13.46.40.md", "2025-10-25 13.56.46.md"])
    }

    func testEachNoteHasItsOwnSpacing() throws {
        try snapshots.snapshotIfDue(note, previous: Data("plan".utf8))
        XCTAssertNotNil(try snapshots.snapshotIfDue(NoteID(relativePath: "Groceries.md"), previous: Data("milk".utf8)))
    }

    func testPruneDeletesSnapshotsOlderThanSevenDaysAndEmptyFolders() throws {
        let other = NoteID(relativePath: "Old.md")
        try snapshots.snapshotIfDue(other, previous: Data("ancient".utf8))
        try snapshots.snapshotIfDue(note, previous: Data("day 0".utf8))
        clock.advance(days: 6)
        try snapshots.snapshotIfDue(note, previous: Data("day 6".utf8))
        clock.advance(days: 2)
        try snapshots.prune()
        XCTAssertEqual(try names(note), ["2025-10-31 13.46.40.md"])
        XCTAssertFalse(FileManager.default.fileExists(atPath: base.appendingPathComponent("Snapshots/Old.md").path))
    }
}
