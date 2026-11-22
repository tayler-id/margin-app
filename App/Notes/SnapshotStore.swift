import CryptoKit
import Foundation

/// Keeps the disk version a save replaces, at most once every 10 minutes per note, for 7 days,
/// under <root>/<relative path>/<yyyy-MM-dd HH.mm.ss>.md, named in UTC so a clock change never
/// makes the newest snapshot look older or newer than it is.
struct SnapshotStore: Sendable {
    let root: URL
    var now: @Sendable () -> Date = { Date() }
    var spacing: TimeInterval = 10 * 60
    var retention: TimeInterval = 7 * 24 * 60 * 60

    static var standardRoot: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/Snapshots", isDirectory: true)
    }

    /// The snapshot folder for one notes folder, under `base`.
    /// The folder's name, then the start of a hash of its path, so two notes folders never share
    /// history and the folder reads as its notes folder in Finder.
    static func root(for notesFolder: URL, in base: URL = standardRoot) -> URL {
        let path = notesFolder.standardizedFileURL.path
        let hash = SHA256.hash(data: Data(path.utf8)).prefix(6).map { String(format: "%02x", $0) }.joined()
        return base.appendingPathComponent("\(notesFolder.standardizedFileURL.lastPathComponent) \(hash)", isDirectory: true)
    }

    /// Copies `previous` into the note's snapshot folder unless its newest snapshot is under 10
    /// minutes old. Returns the snapshot it wrote.
    @discardableResult
    func snapshotIfDue(_ id: NoteID, previous: Data) throws -> URL? {
        let folder = root.appendingPathComponent(id.relativePath, isDirectory: true)
        let time = now()
        if let newest = try snapshots(of: id).compactMap(timestamp).max(), time.timeIntervalSince(newest) < spacing { return nil }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let url = folder.appendingPathComponent(name(for: time))
        try previous.write(to: url, options: .withoutOverwriting)
        return url
    }

    /// Deletes snapshots older than 7 days and the folders they leave empty. One it cannot delete
    /// stops nothing after it, and the first failure is thrown once the rest are done (M10-P3-1).
    func prune() throws {
        try Self.prune(root, before: now().addingTimeInterval(-retention), named: timestamp, skipping: { _ in false })
    }

    private static func prune(_ root: URL, before cutoff: Date, named time: (URL) -> Date?, skipping skipped: (URL) -> Bool) throws {
        guard let enumerator = FileManager.default.enumerator(at: root, includingPropertiesForKeys: [.isDirectoryKey]) else { return }
        var folders: [URL] = []
        var failure: (any Error)?
        for case let url as URL in enumerator {
            if skipped(url) {
                enumerator.skipDescendants()
            } else if (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true {
                folders.append(url)
            } else if let at = time(url), at < cutoff {
                do { try FileManager.default.removeItem(at: url) } catch { failure = failure ?? error }
            }
        }
        for folder in folders.sorted(by: { $0.path.count > $1.path.count }) where (try? FileManager.default.contentsOfDirectory(atPath: folder.path).isEmpty) == true {
            do { try FileManager.default.removeItem(at: folder) } catch { failure = failure ?? error }
        }
        if let failure { throw failure }
    }

    /// Before M8.10 every note's snapshots sat under its own path in `base`, named in local time,
    /// and nothing pruned them. This holds them to the same 7 days and returns how many are left.
    /// A notes folder's own folder, named by `root(for:in:)`, is left to that folder's prune (M8-P2-5).
    static func pruneEarlierLayout(in base: URL, now: Date, retention: TimeInterval = 7 * 24 * 60 * 60) throws -> Int {
        let filed = { (url: URL) in url.deletingLastPathComponent().standardizedFileURL == base.standardizedFileURL && url.lastPathComponent.range(of: #" [0-9a-f]{12}$"#, options: .regularExpression) != nil }
        let local = DateFormatter()
        local.locale = Locale(identifier: "en_US_POSIX")
        local.timeZone = .current
        local.dateFormat = "yyyy-MM-dd HH.mm.ss"
        let time = { (url: URL) in url.pathExtension == "md" ? local.date(from: url.deletingPathExtension().lastPathComponent) : nil }
        try prune(base, before: now.addingTimeInterval(-retention), named: time, skipping: filed)
        guard let left = FileManager.default.enumerator(at: base, includingPropertiesForKeys: nil) else { return 0 }
        var count = 0
        for case let url as URL in left {
            if filed(url) { left.skipDescendants() } else if time(url) != nil { count += 1 }
        }
        return count
    }

    /// Deletes the note's snapshot folder, which holds nothing but its snapshots.
    func forget(_ id: NoteID) throws {
        let folder = root.appendingPathComponent(id.relativePath, isDirectory: true)
        guard FileManager.default.fileExists(atPath: folder.path) else { return }
        try FileManager.default.removeItem(at: folder)
    }

    func snapshots(of id: NoteID) throws -> [URL] {
        let folder = root.appendingPathComponent(id.relativePath, isDirectory: true)
        guard FileManager.default.fileExists(atPath: folder.path) else { return [] }
        return try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
            .filter { timestamp($0) != nil }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// Each snapshot's file name and the time in its name, newest first (M24.26).
    func dated(of id: NoteID) throws -> [(name: String, at: Date)] {
        try snapshots(of: id).reversed().compactMap { url in timestamp(url).map { (url.lastPathComponent, $0) } }
    }

    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }

    private func name(for date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        return String(format: "%04d-%02d-%02d %02d.%02d.%02d.md", c.year ?? 0, c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0, c.second ?? 0)
    }

    private func timestamp(_ url: URL) -> Date? {
        let name = url.lastPathComponent
        guard let match = name.wholeMatch(of: /(\d{4})-(\d{2})-(\d{2}) (\d{2})\.(\d{2})\.(\d{2})\.md/) else { return nil }
        let parts = [match.1, match.2, match.3, match.4, match.5, match.6].compactMap { Int($0) }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts[3], minute: parts[4], second: parts[5]))
    }
}
