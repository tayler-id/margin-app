import Foundation
import OSLog

/// A note id that is empty, absolute, has a `.`, `..` or empty component, or resolves outside
/// the notes root.
struct UnsafeNoteID: Error, Equatable {
    let relativePath: String
}

/// Reads and writes the notes under one root folder. Every path it hands out is a NoteID.
actor NoteStore {
    let root: URL
    let extensions: Set<String>
    let attachmentsFolder: String
    let snapshots: SnapshotStore?

    /// What Margin last read or wrote for each note, so a save can skip unchanged text, refuse
    /// stale versions and write the note back in its own shape.
    private struct Known {
        var text: String?
        var shape: TextShape
        var version: Int
        var readOnly: Bool
    }

    private var known: [NoteID: Known] = [:]

    init(root: URL, extensions: Set<String> = ["md", "markdown"], attachmentsFolder: String = "attachments", snapshots: SnapshotStore? = nil) {
        self.root = root
        self.extensions = extensions
        self.attachmentsFolder = attachmentsFolder
        self.snapshots = snapshots
    }

    /// Lists every note under the root. Skips hidden files and folders (which covers .git,
    /// .obsidian and .trash), node_modules, the attachments folder at the root, packages and
    /// symlinks.
    func scan() throws -> [NoteMeta] {
        let keys: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .contentModificationDateKey, .fileSizeKey]
        guard let enumerator = FileManager.default.enumerator(at: root, includingPropertiesForKeys: Array(keys), options: [.skipsPackageDescendants]) else {
            throw CocoaError(.fileReadNoSuchFile, userInfo: [NSFilePathErrorKey: root.path])
        }
        let base = root.standardizedFileURL.resolvingSymlinksInPath().path + "/"
        var notes: [NoteMeta] = []
        for case let url as URL in enumerator {
            let name = url.lastPathComponent
            let values = try url.resourceValues(forKeys: keys)
            let path = url.standardizedFileURL.resolvingSymlinksInPath().path
            guard path.hasPrefix(base) else { continue }
            let relative = String(path.dropFirst(base.count)).precomposedStringWithCanonicalMapping
            if values.isDirectory == true {
                if name.hasPrefix(".") || name == "node_modules" || relative == attachmentsFolder { enumerator.skipDescendants() }
                continue
            }
            guard values.isRegularFile == true, !name.hasPrefix("."), extensions.contains(url.pathExtension.lowercased()) else { continue }
            notes.append(Self.meta(NoteID(relativePath: relative), values))
        }
        return notes
    }

    /// Reads the exact bytes under NSFileCoordinator, so iCloud Drive and other presenters see
    /// the read, and decodes them with TextCodec.
    func read(_ id: NoteID) throws -> LoadedNote {
        let url = try url(for: id)
        var coordination: NSError?
        var read: Result<Data, any Error> = .failure(CocoaError(.fileReadUnknown))
        NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: [], error: &coordination) { url in
            read = Result { try Data(contentsOf: url) }
        }
        if let coordination { throw coordination }
        let data = try read.get()
        let decoded = TextCodec.decode(data)
        let values = try url.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
        known[id] = Known(text: decoded.text, shape: decoded.shape, version: 0, readOnly: decoded.readOnlyReason != nil)
        return LoadedNote(meta: Self.meta(id, values), text: decoded.text, shape: decoded.shape, diskDigest: TextCodec.digest(data), readOnlyReason: decoded.readOnlyReason)
    }

    enum SaveOutcome: Equatable, Sendable {
        case written(Digest)
        /// The text matches what Margin last read or wrote, so nothing touched the disk.
        case unchanged
        /// A newer version of this note was already written.
        case stale
        case readOnly
    }

    func write(_ id: NoteID, text: String, version: Int) throws -> SaveOutcome {
        let url = try url(for: id)
        let current = known[id] ?? Known(text: nil, shape: TextShape(encoding: .utf8, hasBOM: false, lineEnding: .lf, endsWithNewline: true), version: 0, readOnly: false)
        if current.readOnly { return .readOnly }
        if version <= current.version { return .stale }
        // Bytes, not String ==, which calls "e" plus U+0301 equal to "é" and would drop that edit.
        if let last = current.text, text.utf8.elementsEqual(last.utf8) {
            known[id]?.version = version
            return .unchanged
        }
        let data = TextCodec.encode(text, as: current.shape)
        if let snapshots, FileManager.default.fileExists(atPath: url.path) {
            do {
                try snapshots.snapshotIfDue(id, previous: Data(contentsOf: url))
            } catch {
                Logger(subsystem: "com.tayler.margin", category: "snapshots").error("no snapshot of \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            }
        }
        try replace(url, with: data)
        known[id] = Known(text: text, shape: current.shape, version: version, readOnly: false)
        return .written(TextCodec.digest(data))
    }

    /// The file for `id`. Ids arrive from the page, and an empty one names the root itself, which
    /// replaceItemAt would swap for a file. So every name must be plain and the deepest existing
    /// part of the path must resolve, through symlinks, to a place inside the root.
    private func url(for id: NoteID) throws -> URL {
        let path = id.relativePath
        let names = path.split(separator: "/", omittingEmptySubsequences: false)
        guard !path.isEmpty, names.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." }) else { throw UnsafeNoteID(relativePath: path) }
        let url = root.appendingPathComponent(path)
        let deepest = (0...names.count).reversed()
            .map { depth in names.prefix(depth).reduce(root) { $0.appendingPathComponent(String($1)) } }
            .first { (try? FileManager.default.attributesOfItem(atPath: $0.path)) != nil }
        guard let deepest else { throw UnsafeNoteID(relativePath: path) }
        let base = root.standardizedFileURL.resolvingSymlinksInPath().path
        let resolved = deepest.resolvingSymlinksInPath().path
        guard resolved == base || resolved.hasPrefix(base + "/") else { throw UnsafeNoteID(relativePath: path) }
        return url
    }

    /// Writes a temporary file in the same folder, then swaps it in with replaceItemAt, which
    /// keeps the original's creation date, Finder tags and extended attributes.
    private func replace(_ url: URL, with data: Data) throws {
        let folder = url.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var coordination: NSError?
        var outcome: Result<Void, any Error> = .success(())
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forReplacing, error: &coordination) { url in
            outcome = Result {
                let temporary = folder.appendingPathComponent(".\(url.lastPathComponent).margin-\(UUID().uuidString)")
                defer { try? FileManager.default.removeItem(at: temporary) }
                try data.write(to: temporary)
                if FileManager.default.fileExists(atPath: url.path) {
                    _ = try FileManager.default.replaceItemAt(url, withItemAt: temporary)
                } else {
                    try FileManager.default.moveItem(at: temporary, to: url)
                }
            }
        }
        if let coordination { throw coordination }
        try outcome.get()
    }

    /// The list row snippet for a note, about as many characters as a 248-point row shows.
    /// Reads the file as it is now, so it can run before the note was ever opened. Nil when the
    /// file cannot be read or has no body.
    func snippet(_ id: NoteID, query: String) -> Snippet? {
        guard let url = try? url(for: id), let data = try? Data(contentsOf: url) else { return nil }
        return Snippet.make(body: TextCodec.decode(data).text, query: query, width: 40)
    }

    func pruneSnapshots() throws {
        try snapshots?.prune()
    }

    private static func meta(_ id: NoteID, _ values: URLResourceValues) -> NoteMeta {
        let file = id.relativePath as NSString
        return NoteMeta(
            id: id,
            title: (file.lastPathComponent as NSString).deletingPathExtension,
            folder: file.deletingLastPathComponent,
            modified: values.contentModificationDate ?? .distantPast,
            size: values.fileSize ?? 0
        )
    }
}

/// Where the notes live, or that the panel must ask, from a Debug override, the saved setting
/// and the home folder.
enum NotesLocation: Equatable, Sendable {
    case folder(URL)
    case ask(suggested: URL)

    static func resolve(override: URL?, saved: String?, home: URL) -> NotesLocation {
        if let override { return .folder(override) }
        if let saved, !saved.isEmpty { return .folder(URL(fileURLWithPath: saved, isDirectory: true)) }
        return .ask(suggested: home.appendingPathComponent("Documents/Margin", isDirectory: true))
    }
}
