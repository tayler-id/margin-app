import CryptoKit
import Foundation

/// Whole copies of a notes folder, kept on this Mac apart from any sync (M24.27), under
/// <root>/<yyyy-MM-dd HH.mm.ss>/, named in UTC as snapshots are. Each copy clones its files on
/// APFS, so a backup costs only what changed since the files were cloned.
actor BackupStore {
    /// What one backup holds besides the files: when it was made, how many files it copied,
    /// those iCloud had not put on this Mac, and a fingerprint of what it copied.
    struct Manifest: Codable, Equatable, Sendable {
        var made: String
        var files: Int
        var leftOut: [String]
        var fingerprint: String
    }

    enum Outcome: Equatable, Sendable {
        case made(name: String, files: Int, leftOut: Int)
        case unchanged
        /// The folder holds no file to copy.
        case empty
    }

    let root: URL
    let source: URL
    private let now: @Sendable () -> Date
    private let isOnThisMac: @Sendable (URL) -> Bool
    private let copy: @Sendable (URL, URL) throws -> Void

    static var standardBase: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/Backups", isDirectory: true)
    }

    init(root: URL, source: URL, now: @escaping @Sendable () -> Date = { Date() }, isOnThisMac: @escaping @Sendable (URL) -> Bool = BackupStore.downloaded, copy: @escaping @Sendable (URL, URL) throws -> Void = { try FileManager.default.copyItem(at: $0, to: $1) }) {
        self.root = root
        self.source = source
        self.now = now
        self.isOnThisMac = isOnThisMac
        self.copy = copy
    }

    /// Whether a file's bytes are on this Mac, so copying it starts no download: any file outside
    /// iCloud, and one iCloud holds a current copy of.
    static func downloaded(_ url: URL) -> Bool {
        let values = try? url.resourceValues(forKeys: [.isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey])
        return values?.isUbiquitousItem != true || values?.ubiquitousItemDownloadingStatus == .current
    }

    /// Copies the notes folder unless nothing changed since the newest backup, or always when
    /// `force` holds. It writes under a hidden name and renames the folder once every file is in.
    func backUp(force: Bool) throws -> Outcome {
        let (files, leftOut) = try sourceFiles()
        guard !files.isEmpty else { return .empty }
        let fingerprint = Self.fingerprint(files)
        if !force, let newest = try list().first, let manifest = try? manifest(of: newest.name), manifest.fingerprint == fingerprint, manifest.leftOut == leftOut { return .unchanged }
        let time = now()
        let name = Self.name(for: time)
        let partial = root.appendingPathComponent(".\(name).partial", isDirectory: true)
        try FileManager.default.createDirectory(at: partial, withIntermediateDirectories: true)
        do {
            for file in files {
                let target = partial.appendingPathComponent(file.path)
                try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                try copy(source.appendingPathComponent(file.path), target)
            }
            let manifest = Manifest(made: time.ISO8601Format(), files: files.count, leftOut: leftOut, fingerprint: fingerprint)
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
            try encoder.encode(manifest).write(to: partial.appendingPathComponent("backup.json"))
            try FileManager.default.moveItem(at: partial, to: root.appendingPathComponent(name, isDirectory: true))
        } catch {
            try? FileManager.default.removeItem(at: partial)
            throw error
        }
        return .made(name: name, files: files.count, leftOut: leftOut.count)
    }

    /// The backups, newest first, by the time in their names.
    func list() throws -> [(name: String, at: Date)] {
        guard FileManager.default.fileExists(atPath: root.path) else { return [] }
        return try FileManager.default.contentsOfDirectory(atPath: root.path)
            .compactMap { name in Self.time(of: name).map { (name, $0) } }
            .sorted { $0.at > $1.at }
    }

    enum BackupError: LocalizedError, Equatable {
        case noSuchBackup, noSuchNote
        var errorDescription: String? {
            switch self {
            case .noSuchBackup: "Margin has no such backup."
            case .noSuchNote: "That backup holds no such file."
            }
        }
    }

    /// The notes a backup holds, by path, each with what it is in the notes folder now (M24.271).
    func notes(in name: String, extensions: Set<String>) throws -> [(path: String, state: BackupNoteState)] {
        let folder = try backup(named: name)
        guard let walk = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.isRegularFileKey], options: [.skipsHiddenFiles]) else { return [] }
        let base = folder.standardizedFileURL.path + "/"
        var found: [(path: String, state: BackupNoteState)] = []
        // An encrypted note, `<name>.md.age`, is a note too (M42.31).
        for case let url as URL in walk where extensions.contains(url.pathExtension.lowercased()) || url.lastPathComponent.lowercased().hasSuffix(".md.age") {
            guard try url.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else { continue }
            let path = String(url.standardizedFileURL.path.dropFirst(base.count))
            let now = source.appendingPathComponent(path)
            let state: BackupNoteState = !FileManager.default.fileExists(atPath: now.path) ? .gone : (try? Data(contentsOf: now)) == (try? Data(contentsOf: url)) ? .same : .changed
            found.append((path, state))
        }
        return found.sorted { $0.path.localizedStandardCompare($1.path) == .orderedAscending }
    }

    /// Puts a backed-up note back without overwriting anything: at its path when nothing is there,
    /// and otherwise beside it with the backup's time in its name. Returns the path it wrote, or
    /// nil when the note is the same as now.
    func restore(_ path: String, from name: String, label: String) throws -> String? {
        let folder = try backup(named: name)
        let copy = folder.appendingPathComponent(path)
        guard copy.standardizedFileURL.path.hasPrefix(folder.standardizedFileURL.path + "/"), FileManager.default.fileExists(atPath: copy.path) else { throw BackupError.noSuchNote }
        let target = source.appendingPathComponent(path)
        if !FileManager.default.fileExists(atPath: target.path) {
            try FileManager.default.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try FileManager.default.copyItem(at: copy, to: target)
            return path
        }
        if (try? Data(contentsOf: target)) == (try? Data(contentsOf: copy)) { return nil }
        let encrypted = NoteID(relativePath: path).isEncrypted
        let stem = encrypted ? String(path.dropLast(".md.age".count)) : (path as NSString).deletingPathExtension
        let ext = encrypted ? "md.age" : (path as NSString).pathExtension
        var beside = "\(stem) (backup \(label)).\(ext)"
        var count = 2
        while FileManager.default.fileExists(atPath: source.appendingPathComponent(beside).path) {
            beside = "\(stem) (backup \(label) \(count)).\(ext)"
            count += 1
        }
        try FileManager.default.copyItem(at: copy, to: source.appendingPathComponent(beside))
        return beside
    }

    /// The newest backup that holds a file at `path`, or nil when none does (M24.51).
    func newest(holding path: String) throws -> (name: String, at: Date)? {
        for backup in try list() {
            let folder = root.appendingPathComponent(backup.name, isDirectory: true)
            let copy = folder.appendingPathComponent(path)
            guard copy.standardizedFileURL.path.hasPrefix(folder.standardizedFileURL.path + "/") else { return nil }
            if (try? copy.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true { return backup }
        }
        return nil
    }

    /// A backup's folder, by a name `list` gives, so a name can never reach outside the backups.
    private func backup(named name: String) throws -> URL {
        guard try list().contains(where: { $0.name == name }) else { throw BackupError.noSuchBackup }
        return root.appendingPathComponent(name, isDirectory: true)
    }

    func manifest(of name: String) throws -> Manifest {
        try JSONDecoder().decode(Manifest.self, from: Data(contentsOf: root.appendingPathComponent(name).appendingPathComponent("backup.json")))
    }

    /// Deletes every backup `BackupTiers.kept` does not keep, and returns their names.
    @discardableResult
    func prune(calendar: Calendar = .current) throws -> [String] {
        let all = try list()
        let kept = BackupTiers.kept(all.map(\.at), now: now(), calendar: calendar)
        let gone = all.filter { !kept.contains($0.at) }.map(\.name)
        for name in gone { try FileManager.default.removeItem(at: root.appendingPathComponent(name, isDirectory: true)) }
        return gone.sorted()
    }

    struct SourceFile: Equatable, Sendable {
        var path: String
        var size: Int
        var modified: Date
    }

    /// The notes folder's files outside hidden files and folders, by path, and the paths of
    /// those iCloud has not put on this Mac.
    private func sourceFiles() throws -> ([SourceFile], [String]) {
        let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey, .contentModificationDateKey]
        guard let walk = FileManager.default.enumerator(at: source, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles]) else { return ([], []) }
        let base = source.standardizedFileURL.path.hasSuffix("/") ? source.standardizedFileURL.path : source.standardizedFileURL.path + "/"
        var files: [SourceFile] = []
        var leftOut: [String] = []
        for case let url as URL in walk {
            let values = try url.resourceValues(forKeys: Set(keys))
            guard values.isRegularFile == true else { continue }
            let path = String(url.standardizedFileURL.path.dropFirst(base.count))
            guard isOnThisMac(url) else {
                leftOut.append(path)
                continue
            }
            files.append(SourceFile(path: path, size: values.fileSize ?? 0, modified: values.contentModificationDate ?? .distantPast))
        }
        return (files.sorted { $0.path < $1.path }, leftOut.sorted())
    }

    static func fingerprint(_ files: [SourceFile]) -> String {
        let lines = files.map { "\($0.path)\t\($0.size)\t\($0.modified.timeIntervalSince1970)" }.joined(separator: "\n")
        return SHA256.hash(data: Data(lines.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    private static var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }

    static func name(for date: Date) -> String {
        let c = utc.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
        return String(format: "%04d-%02d-%02d %02d.%02d.%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0, c.second ?? 0)
    }

    static func time(of name: String) -> Date? {
        guard let match = name.wholeMatch(of: /(\d{4})-(\d{2})-(\d{2}) (\d{2})\.(\d{2})\.(\d{2})/) else { return nil }
        let parts = [match.1, match.2, match.3, match.4, match.5, match.6].compactMap { Int($0) }
        return utc.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2], hour: parts[3], minute: parts[4], second: parts[5]))
    }
}

/// Which backups to keep: the newest in each hour of the last 24 hours, each day of the last 14
/// days, each week of the last 26 weeks, and each month, as Ulysses's tiers count them.
enum BackupTiers {
    static func kept(_ times: [Date], now: Date, calendar: Calendar) -> Set<Date> {
        let newest = times.sorted(by: >)
        let tiers: [(Set<Calendar.Component>, TimeInterval?)] = [
            ([.year, .month, .day, .hour], 24 * 3_600),
            ([.year, .month, .day], 14 * 86_400),
            ([.yearForWeekOfYear, .weekOfYear], 26 * 7 * 86_400),
            ([.year, .month], nil),
        ]
        var kept = Set<Date>()
        for (components, window) in tiers {
            var seen = Set<DateComponents>()
            for time in newest where window.map({ now.timeIntervalSince(time) < $0 }) ?? true {
                if seen.insert(calendar.dateComponents(components, from: time)).inserted { kept.insert(time) }
            }
        }
        return kept
    }
}
