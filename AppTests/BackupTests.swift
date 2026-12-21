import XCTest
@testable import Margin

/// M24.27: which backups the tiers keep, on literal times.
final class BackupTiersTests: XCTestCase {
    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        calendar.firstWeekday = 2
        calendar.minimumDaysInFirstWeek = 4
        return calendar
    }

    private func at(_ text: String) -> Date {
        guard let date = BackupStore.time(of: text) else { fatalError(text) }
        return date
    }

    private func kept(_ times: [String], now: String) -> [String] {
        BackupTiers.kept(times.map(at), now: at(now), calendar: calendar).map(BackupStore.name(for:)).sorted()
    }

    /// Each kept time but the first is kept by one tier alone: 09.10 and 23.00 by the hours, 11-12
    /// by the days, 10-12 by the weeks, and 03-10 and 2025-12-31 by the months.
    func testTheNewestOfEachHourDayWeekAndMonthIsKept() {
        let times = [
            "2026-11-14 10.30.00", "2026-11-14 10.05.00", "2026-11-14 09.10.00",
            "2026-11-13 23.00.00", "2026-11-13 08.00.00", "2026-11-12 12.00.00",
            "2026-11-02 12.00.00", "2026-11-01 12.00.00",
            "2026-10-22 12.00.00", "2026-10-20 12.00.00", "2026-10-12 12.00.00",
            "2026-03-10 12.00.00", "2026-03-03 12.00.00", "2025-12-31 12.00.00", "2025-12-01 12.00.00",
        ]
        XCTAssertEqual(kept(times, now: "2026-11-14 11.00.00"), [
            "2025-12-31 12.00.00",
            "2026-03-10 12.00.00",
            "2026-10-12 12.00.00",
            "2026-10-22 12.00.00",
            "2026-11-01 12.00.00",
            "2026-11-02 12.00.00",
            "2026-11-12 12.00.00",
            "2026-11-13 23.00.00",
            "2026-11-14 09.10.00",
            "2026-11-14 10.30.00",
        ], "10.05 shares an hour, 11-13 08.00 a day, 10-20 a week, and 03-03 and 2025-12-01 a month, each with a newer one")
    }

    func testHoursOlderThanADayKeepOnlyTheirDaysNewest() {
        let hourly = (0..<30).map { BackupStore.name(for: at("2026-11-13 00.00.00").addingTimeInterval(Double($0) * 3_600)) }
        let left = kept(hourly, now: "2026-11-14 05.30.00")
        XCTAssertEqual(left.count, 24)
        XCTAssertEqual(left.first, "2026-11-13 06.00.00")
        XCTAssertEqual(left.last, "2026-11-14 05.00.00")
    }
}


/// M24.27: one backup of a notes folder, and the tiers applied to the folder of backups.
final class BackupStoreTests: XCTestCase {
    private var base: URL!
    private var source: URL!
    private var root: URL!
    private let ten = BackupStore.time(of: "2026-11-14 10.30.00") ?? .distantPast

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("BackupStoreTests-\(UUID().uuidString)")
        source = base.appendingPathComponent("Notes", isDirectory: true)
        root = base.appendingPathComponent("Backups", isDirectory: true)
        for (path, text) in ["a.md": "# A\n", "Sub/b.md": "# B\n", "Sub/pier.png": "PNG", "Cloud/c.md": "# C\n", ".hidden.md": "no\n", ".obsidian/app.json": "{}"] {
            let url = source.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
        }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func store(at time: Date, copy: (@Sendable (URL, URL) throws -> Void)? = nil) -> BackupStore {
        let fixed = time
        let notLocal: @Sendable (URL) -> Bool = { $0.lastPathComponent != "c.md" }
        if let copy { return BackupStore(root: root, source: source, now: { fixed }, isOnThisMac: notLocal, copy: copy) }
        return BackupStore(root: root, source: source, now: { fixed }, isOnThisMac: notLocal)
    }

    func testABackupCopiesTheFolderPassingOverHiddenFilesAndNamesWhatICloudLeftOut() async throws {
        let outcome = try await store(at: ten).backUp(force: false)
        XCTAssertEqual(outcome, .made(name: "2026-11-14 10.30.00", files: 3, leftOut: 1))
        let made = root.appendingPathComponent("2026-11-14 10.30.00")
        XCTAssertEqual(try String(contentsOf: made.appendingPathComponent("Sub/b.md"), encoding: .utf8), "# B\n")
        XCTAssertEqual(try Data(contentsOf: made.appendingPathComponent("Sub/pier.png")), Data("PNG".utf8))
        for gone in [".hidden.md", ".obsidian", "Cloud/c.md"] {
            XCTAssertFalse(FileManager.default.fileExists(atPath: made.appendingPathComponent(gone).path), gone)
        }
        let manifest = try await store(at: ten).manifest(of: "2026-11-14 10.30.00")
        XCTAssertEqual(manifest.made, "2026-11-14T10:30:00Z")
        XCTAssertEqual(manifest.files, 3)
        XCTAssertEqual(manifest.leftOut, ["Cloud/c.md"])
        XCTAssertEqual(manifest.fingerprint.count, 64)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).sorted(), ["2026-11-14 10.30.00"], "no partial folder stays")
    }

    func testNothingChangedMakesNoneUnlessForcedAndAChangeMakesOne() async throws {
        _ = try await store(at: ten).backUp(force: false)
        let later = ten.addingTimeInterval(3_600)
        let again = try await store(at: later).backUp(force: false)
        XCTAssertEqual(again, .unchanged)
        let forced = try await store(at: later).backUp(force: true)
        XCTAssertEqual(forced, .made(name: "2026-11-14 11.30.00", files: 3, leftOut: 1))
        try Data("# A, longer\n".utf8).write(to: source.appendingPathComponent("a.md"))
        let changed = try await store(at: later.addingTimeInterval(3_600)).backUp(force: false)
        XCTAssertEqual(changed, .made(name: "2026-11-14 12.30.00", files: 3, leftOut: 1))
        let names = try await store(at: ten).list().map(\.name)
        XCTAssertEqual(names, ["2026-11-14 12.30.00", "2026-11-14 11.30.00", "2026-11-14 10.30.00"])
    }

    func testAFailedCopyLeavesNoHalfMadeFolder() async throws {
        struct Refused: Error {}
        let failing = store(at: ten) { from, to in
            if from.lastPathComponent == "b.md" { throw Refused() }
            try FileManager.default.copyItem(at: from, to: to)
        }
        do {
            _ = try await failing.backUp(force: false)
            XCTFail("the copy went on past a refused file")
        } catch is Refused {}
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path), [])
    }

    func testAFolderWithNoFilesMakesNoBackup() async throws {
        try FileManager.default.removeItem(at: source)
        try FileManager.default.createDirectory(at: source.appendingPathComponent(".margin-snapshots"), withIntermediateDirectories: true)
        let outcome = try await store(at: ten).backUp(force: true)
        XCTAssertEqual(outcome, .empty)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.path))
    }

    func testPruneDeletesWhatTheTiersDrop() async throws {
        for name in ["2026-11-14 10.30.00", "2026-11-14 10.05.00", "2026-11-13 08.00.00", "2026-11-13 23.00.00", "not a backup"] {
            try FileManager.default.createDirectory(at: root.appendingPathComponent(name), withIntermediateDirectories: true)
        }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        let gone = try await store(at: ten.addingTimeInterval(1_800)).prune(calendar: calendar)
        XCTAssertEqual(gone, ["2026-11-13 08.00.00", "2026-11-14 10.05.00"])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).sorted(), ["2026-11-13 23.00.00", "2026-11-14 10.30.00", "not a backup"])
    }
}

/// M24.27: Back Up Now and the schedule, through the model.
@MainActor
final class BackupModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    final class Waits: @unchecked Sendable {
        private let lock = NSLock()
        private var list: [Duration] = []
        func add(_ wait: Duration) -> Int { lock.withLock { list.append(wait); return list.count } }
        var all: [Duration] { lock.withLock { list } }
    }

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("BackupModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Notes"), withIntermediateDirectories: true)
        try Data("# Plan\n".utf8).write(to: root.appendingPathComponent("Notes/Plan.md"))
        try Data("# Draft\n".utf8).write(to: root.appendingPathComponent("Notes/Draft.md"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathComponent("Snapshots")
        model.backupsBase = root.appendingPathComponent("Backups")
    }

    override func tearDown() async throws {
        model.backupLoop?.cancel()
        try? FileManager.default.removeItem(at: root)
    }

    private var notices: [String] { editor.sent.compactMap { if case .notice(let notice) = $0 { notice.text } else { nil } } }

    func testBackUpNowCopiesTheFolderAndSaysSo() async throws {
        model.backupSleep = { _ in throw CancellationError() }
        try await model.choose(root.appendingPathComponent("Notes"), remember: false)
        await model.stopWatching()
        await model.backUpNow()
        XCTAssertEqual(notices, ["Backed up 2 files."])
        let made = try FileManager.default.contentsOfDirectory(atPath: model.backupsRoot.path).filter { !$0.hasPrefix(".") }
        XCTAssertEqual(made.count, 1)
        XCTAssertTrue(model.backupsRoot.path.hasPrefix(root.appendingPathComponent("Backups").path), "under the base, apart from the notes folder")
        XCTAssertEqual(try String(contentsOf: model.backupsRoot.appendingPathComponent(made[0]).appendingPathComponent("Plan.md"), encoding: .utf8), "# Plan\n")
    }

    func testTheFirstBackupComesFiveMinutesInAndThenEachHour() async throws {
        let waits = Waits()
        model.backupSleep = { wait in
            if waits.add(wait) > 2 { throw CancellationError() }
        }
        model.schedulesBackups = true
        try await model.choose(root.appendingPathComponent("Notes"), remember: false)
        await model.stopWatching()
        await model.backupLoop?.value
        XCTAssertEqual(waits.all, [.seconds(300), .seconds(3_600), .seconds(3_600)])
        let made = try FileManager.default.contentsOfDirectory(atPath: model.backupsRoot.path).filter { !$0.hasPrefix(".") }
        XCTAssertEqual(made.count, 1, "the second hour found nothing changed")
        XCTAssertEqual(notices, [], "a backup on the hour says nothing when it works")
    }

    func testABackupThatFailsSaysWhy() async throws {
        model.backupSleep = { _ in throw CancellationError() }
        try Data("a file where the folder should be".utf8).write(to: root.appendingPathComponent("Backups"))
        try await model.choose(root.appendingPathComponent("Notes"), remember: false)
        await model.stopWatching()
        await model.backUpNow()
        XCTAssertEqual(notices.count, 1)
        XCTAssertTrue(notices.first?.hasPrefix("Margin could not back up the notes folder.") == true, notices.first ?? "no notice")
    }
}
