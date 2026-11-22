import Foundation
import OSLog

/// A note id that is empty, absolute, has a `.`, `..` or empty component, or resolves outside
/// the notes root.
struct UnsafeNoteID: Error, Equatable {
    let relativePath: String
}

/// The note is an iCloud Drive placeholder. Margin asked iCloud for it; it opens once it arrives,
/// unless iCloud refused the request.
struct NotDownloaded: Error, Equatable {
    let id: NoteID
    var refused = false
}

/// Reads and writes the notes under one root folder. Every path it hands out is a NoteID.
actor NoteStore {
    let root: URL
    private(set) var extensions: Set<String>
    private(set) var attachmentsFolder: String
    let snapshots: SnapshotStore?

    /// What Margin last read or wrote for each note, so a save can skip unchanged text, refuse
    /// stale versions and write the note back in its own shape.
    private struct Known {
        var text: String?
        var shape: TextShape
        var version: Int
        var readOnly: Bool
        /// The digest of the bytes Margin last read or wrote, so its own write is not news.
        var digest: Digest?
        /// The file's inode after that read or write, so a rename outside Margin can be followed.
        var inode: Int?
    }

    /// The disk text of a note that changed outside Margin since it last read or wrote it.
    struct ExternalText: Equatable, Sendable {
        let text: String
        let readOnlyReason: String?
        /// The bytes as they are on disk, for a conflict copy.
        let data: Data
        let shape: TextShape
        let digest: Digest
        let inode: Int?
    }

    /// Copies `data`, the disk version of `id`, to "<title> (conflict yyyy-MM-dd HHmm).md" next
    /// to it, numbered from 2 when that name is taken, and returns the copy's id.
    func writeConflictCopy(of id: NoteID, data: Data, at date: Date) throws -> NoteID {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd HHmm"
        let stamp = formatter.string(from: date)
        let file = id.relativePath as NSString
        let folder = file.deletingLastPathComponent
        // A copy of an encrypted note stays one, "Plan (conflict …).md.age", so it lists and stays sealed.
        let title = id.isEncrypted ? String(file.lastPathComponent.dropLast(".md.age".count)) : (file.lastPathComponent as NSString).deletingPathExtension
        let ext = id.isEncrypted ? "md.age" : file.pathExtension.isEmpty ? "md" : file.pathExtension
        for number in 1...999 {
            let name = "\(title) (conflict \(stamp)\(number == 1 ? "" : " \(number)")).\(ext)"
            let copy = NoteID(relativePath: folder.isEmpty ? name : folder + "/" + name)
            let url = try url(for: copy)
            guard !FileManager.default.fileExists(atPath: url.path) else { continue }
            try replace(url, with: data)
            return copy
        }
        throw CocoaError(.fileWriteFileExists, userInfo: [NSFilePathErrorKey: id.relativePath])
    }

    /// Finds which of `candidates` is the file `id` was, by inode, after `id`'s path went away,
    /// and carries what Margin knows about `id` over to it in the same step.
    func follow(_ id: NoteID, among candidates: [NoteID]) -> NoteID? {
        guard let wanted = known[id]?.inode,
              let moved = candidates.first(where: { $0 != id && (try? url(for: $0)).flatMap(inode(of:)) == wanted })
        else { return nil }
        known[moved] = known[id]
        known[id] = nil
        moveAuthorship(from: id, to: moved)
        return moved
    }

    /// The note's inode now, so a pin can follow the note when it moves outside Margin.
    func inode(_ id: NoteID) -> Int? {
        (try? url(for: id)).flatMap(inode(of:))
    }

    private func inode(of url: URL) -> Int? {
        (try? FileManager.default.attributesOfItem(atPath: url.path))?[.systemFileNumber] as? Int
    }

    /// Reads the note again after an outside change. Nil when the bytes are the ones Margin
    /// last read or wrote, which covers the event its own write causes. It changes nothing, so
    /// until `adopt` runs the next save still finds the outside edit on disk and copies it.
    func readOutsideEdit(_ id: NoteID) throws -> ExternalText? {
        let url = try url(for: id)
        let data = try coordinatedRead(url)
        let digest = TextCodec.digest(data)
        guard let current = known[id], current.digest != digest else { return nil }
        let decoded = TextCodec.decode(data)
        return ExternalText(text: decoded.text, readOnlyReason: decoded.readOnlyReason, data: data, shape: decoded.shape, digest: digest, inode: inode(of: url))
    }

    /// Takes an outside edit as the note's base, once the editor shows it or a conflict copy holds it.
    func adopt(_ external: ExternalText, for id: NoteID) {
        guard let current = known[id] else { return }
        // An age file is not text, and whether its note opens read-only is the plaintext's to say.
        known[id] = Known(text: external.text, shape: external.shape, version: current.version, readOnly: !id.isEncrypted && external.readOnlyReason != nil, digest: external.digest, inode: external.inode)
    }

    /// Writes an outside edit to a conflict copy and adopts it in one step, so no save can land
    /// between the two and copy the same bytes again.
    func keep(_ external: ExternalText, of id: NoteID, at date: Date) throws -> NoteID {
        let copy = try writeConflictCopy(of: id, data: external.data, at: date)
        adopt(external, for: id)
        return copy
    }

    /// Reads the exact bytes under NSFileCoordinator, so iCloud Drive and other presenters see it.
    func coordinatedRead(_ url: URL) throws -> Data {
        var coordination: NSError?
        var read: Result<Data, any Error> = .failure(CocoaError(.fileReadUnknown))
        NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: [], error: &coordination) { url in
            read = Result { try Data(contentsOf: url) }
        }
        if let coordination { throw coordination }
        return try read.get()
    }

    private var known: [NoteID: Known] = [:]

    /// Notes Margin renamed or moved to the Trash, so a save still in flight under the old name
    /// writes nothing. A note that comes back at that name, by create, restore, rename or read,
    /// leaves the set.
    private var departed: Set<NoteID> = []

    /// How many folder walks ran, so a test can see that a folder was not walked.
    private(set) var folderWalks = 0

    /// Asks iCloud Drive to download a file. Tests replace it, since real iCloud is not there.
    let startDownload: @Sendable (URL) throws -> Void

    /// Called with a new file's place once its name is chosen and before it is written. Tests write
    /// a file there, as another app could in that moment.
    private let named: @Sendable (URL) -> Void

    /// Whether a file's contents are still in iCloud. Tests replace it, since only iCloud makes one.
    let isDataless: @Sendable (URL) -> Bool

    init(
        root: URL, extensions: Set<String> = ["md", "markdown"], attachmentsFolder: String = "attachments", snapshots: SnapshotStore? = nil,
        startDownload: @escaping @Sendable (URL) throws -> Void = { try FileManager.default.startDownloadingUbiquitousItem(at: $0) },
        trashItem: @escaping @Sendable (URL) throws -> URL = NoteStore.systemTrash,
        named: @escaping @Sendable (URL) -> Void = { _ in },
        isDataless: @escaping @Sendable (URL) -> Bool = NoteStore.isDataless
    ) {
        self.named = named
        self.isDataless = isDataless
        self.startDownload = startDownload
        self.trashItem = trashItem
        self.root = root
        self.extensions = extensions
        self.attachmentsFolder = attachmentsFolder
        self.snapshots = snapshots
    }

    /// A file iCloud Drive keeps only in the cloud has SF_DATALESS set. Reading it waits on the
    /// download, which on 2026-11-18 held the store for 106 seconds, so callers check this first.
    /// stat reads the flag without starting the download.
    nonisolated static func isDataless(_ url: URL) -> Bool {
        var info = stat()
        guard lstat(url.path, &info) == 0 else { return false }
        return info.st_flags & UInt32(SF_DATALESS) != 0
    }

    /// Lists every note under the root. Skips hidden files and folders (which covers .git,
    /// .obsidian and .trash), node_modules, the attachments folder at the root, packages and
    /// symlinks.
    func scan() throws -> [NoteMeta] {
        try scan(from: root)
    }

    private static let scanKeys: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .contentModificationDateKey, .creationDateKey, .fileSizeKey]

    /// Settings changed which files are notes and where pasted images go. The next scan uses both.
    func reconfigure(extensions: Set<String>, attachmentsFolder: String) {
        self.extensions = extensions
        self.attachmentsFolder = attachmentsFolder
    }

    /// The notes under `folder`, which is the root or a folder inside it. An entry whose values
    /// cannot be read, such as one deleted mid-scan, is skipped rather than failing the scan.
    private func scan(from folder: URL) throws -> [NoteMeta] {
        folderWalks += 1
        guard let enumerator = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: Array(Self.scanKeys), options: [.skipsPackageDescendants]) else {
            throw CocoaError(.fileReadNoSuchFile, userInfo: [NSFilePathErrorKey: folder.path])
        }
        var notes: [NoteMeta] = []
        var placeholders: [NoteMeta] = []
        for case let url as URL in enumerator {
            guard let values = try? url.resourceValues(forKeys: Self.scanKeys), let relative = relativePath(of: url.path) else { continue }
            if values.isDirectory == true {
                if isSkippedFolder(relative) { enumerator.skipDescendants() }
                continue
            }
            guard values.isRegularFile == true else { continue }
            if isNotePath(relative) {
                notes.append(Self.meta(NoteID(relativePath: relative), values))
            } else if let target = placeholderTarget(relative), let meta = placeholderMeta(target) {
                placeholders.append(meta)
            }
        }
        let real = Set(notes.map(\.id))
        return notes + placeholders.filter { !real.contains($0.id) }
    }

    /// The note an iCloud Drive placeholder stands for: ".Plan.md.icloud" stands for "Plan.md" in
    /// the same folder. Nil for any other file, or a placeholder for something that is not a note.
    private func placeholderTarget(_ relative: String) -> String? {
        let file = relative as NSString
        let name = file.lastPathComponent
        guard name.hasPrefix("."), name.hasSuffix(".icloud"), name.count > ".icloud".count + 1 else { return nil }
        let inner = String(name.dropFirst().dropLast(".icloud".count))
        let folder = file.deletingLastPathComponent
        let target = folder.isEmpty ? inner : folder + "/" + inner
        return isNotePath(target) ? target : nil
    }

    private func placeholderURL(for target: String) -> URL {
        let file = target as NSString
        let folder = file.deletingLastPathComponent
        let name = ".\(file.lastPathComponent).icloud"
        return root.appendingPathComponent(folder.isEmpty ? name : folder + "/" + name)
    }

    /// The list entry for a note that is still in iCloud, sized from its placeholder.
    private func placeholderMeta(_ target: String) -> NoteMeta? {
        let url = placeholderURL(for: target)
        guard let values = try? url.resourceValues(forKeys: Self.scanKeys), values.isRegularFile == true else { return nil }
        let plist = (try? Data(contentsOf: url)).flatMap { try? PropertyListSerialization.propertyList(from: $0, format: nil) as? [String: Any] }
        var meta = Self.meta(NoteID(relativePath: target), values)
        meta.size = plist?["NSURLFileSizeKey"] as? Int ?? 0
        meta.isPlaceholder = true
        return meta
    }

    /// The NFC path relative to the root for an absolute path inside it, nil for one outside.
    /// A path that no longer exists cannot resolve its symlinks, and FSEvents reports
    /// /private/var where the root resolves to /var, so the deepest part that exists is
    /// resolved and the rest appended. The walk takes at most one step per path component.
    private func relativePath(of path: String) -> String? {
        let base = root.standardizedFileURL.resolvingSymlinksInPath().path + "/"
        let components = URL(fileURLWithPath: path).standardizedFileURL.pathComponents
        guard let split = (1...max(components.count, 1)).reversed().first(where: {
            FileManager.default.fileExists(atPath: NSString.path(withComponents: Array(components.prefix($0))))
        }) else { return nil }
        let head = URL(fileURLWithPath: NSString.path(withComponents: Array(components.prefix(split)))).resolvingSymlinksInPath()
        let resolved = components.dropFirst(split).reduce(head) { $0.appendingPathComponent($1) }.path
        guard resolved.hasPrefix(base) else { return nil }
        return String(resolved.dropFirst(base.count)).precomposedStringWithCanonicalMapping
    }

    /// Hidden folders (which covers .git, .obsidian and .trash), node_modules, and the
    /// attachments folder at the root.
    private func isSkippedFolder(_ relative: String) -> Bool {
        let name = (relative as NSString).lastPathComponent
        return name.hasPrefix(".") || name == "node_modules" || relative == attachmentsFolder
    }

    /// A folder that is skipped or sits inside one.
    private func isInSkippedFolder(_ relative: String) -> Bool {
        let parts = relative.split(separator: "/").map(String.init)
        return parts.indices.contains { isSkippedFolder(parts[0...$0].joined(separator: "/")) }
    }

    /// Whether the note list would show this path, which is all a page may read or write.
    func isNote(_ id: NoteID) -> Bool { isNotePath(id.relativePath) }

    /// A note's relative path: a visible file with a note extension, under no skipped folder.
    private func isNotePath(_ relative: String) -> Bool {
        let parts = relative.split(separator: "/").map(String.init)
        // An encrypted note, `<name>.md.age`, is a note too (M42.3).
        guard let name = parts.last, !name.hasPrefix("."), extensions.contains((name as NSString).pathExtension.lowercased()) || name.lowercased().hasSuffix(".md.age") else { return false }
        return !parts.dropLast().indices.contains { isSkippedFolder(parts[0...$0].joined(separator: "/")) }
    }

    /// Reads the exact bytes under NSFileCoordinator, so iCloud Drive and other presenters see
    /// the read, and decodes them with TextCodec.
    func read(_ id: NoteID) throws -> LoadedNote {
        guard !id.isEncrypted else { throw EncryptedNote(id: id) }
        return try load(id).note
    }

    /// An encrypted note's age file as it is on disk, which only the editor's open reads, and the
    /// base a save checks against (M42.3).
    func readEncrypted(_ id: NoteID) throws -> SealedNote {
        let (note, data) = try load(id)
        return SealedNote(meta: note.meta, data: data, digest: note.diskDigest)
    }

    private func load(_ id: NoteID) throws -> (note: LoadedNote, data: Data) {
        departed.remove(id)
        let url = try url(for: id)
        // Newer iCloud Drive keeps a note in the cloud as a dataless file where older iCloud Drive left a placeholder.
        let exists = FileManager.default.fileExists(atPath: url.path)
        if exists ? isDataless(url) : placeholderMeta(id.relativePath) != nil {
            var refused = false
            do {
                try startDownload(url)
            } catch {
                refused = true
                Logger(subsystem: "com.tayler.margin", category: "store").error("could not start downloading \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            }
            known[id] = Known(text: nil, shape: TextShape(encoding: .utf8, hasBOM: false, lineEnding: .lf, endsWithNewline: true), version: 0, readOnly: true)
            throw NotDownloaded(id: id, refused: refused)
        }
        let data = try coordinatedRead(url)
        let decoded = TextCodec.decode(data)
        let values = try url.resourceValues(forKeys: [.contentModificationDateKey, .creationDateKey, .fileSizeKey])
        known[id] = Known(text: decoded.text, shape: decoded.shape, version: 0, readOnly: !id.isEncrypted && decoded.readOnlyReason != nil, digest: TextCodec.digest(data), inode: inode(of: url))
        return (LoadedNote(meta: Self.meta(id, values), text: decoded.text, shape: decoded.shape, diskDigest: TextCodec.digest(data), readOnlyReason: decoded.readOnlyReason), data)
    }

    /// A note's text for any reader but the editor. `known` stands for what the editor holds, so
    /// this leaves it alone. Updating it would hide an outside edit from the watcher and from a
    /// save's conflict check. It asks for no download, and takes no file coordination, which costs
    /// more than the read. A torn read fails the hash check at Accept. Off the actor, so a search
    /// can read its hits at once.
    nonisolated func peek(_ id: NoteID) async throws -> LoadedNote {
        // No reader but the editor's open gets an encrypted note, even as ciphertext (M42.3, D61).
        guard !id.isEncrypted else { throw EncryptedNote(id: id) }
        let url = try url(for: id)
        let data = try Data(contentsOf: url)
        let decoded = TextCodec.decode(data)
        let values = try url.resourceValues(forKeys: [.contentModificationDateKey, .creationDateKey, .fileSizeKey])
        return LoadedNote(meta: Self.meta(id, values), text: decoded.text, shape: decoded.shape, diskDigest: TextCodec.digest(data), readOnlyReason: decoded.readOnlyReason)
    }

    /// The extensions pasted images are written under, by MIME type. Raster images only, since an
    /// SVG can carry script.
    static let imageExtensions = ["image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/heic": "heic", "image/tiff": "tiff"]

    struct UnsupportedImage: LocalizedError {
        var errorDescription: String? { "Margin pastes PNG, JPEG, GIF, WebP, HEIC and TIFF images." }
    }

    /// Writes a pasted or dropped image into the attachments folder at the root as
    /// "yyyy-MM-dd HH.mm.ss.<ext>", numbered from 2 when that name is taken, and returns its path
    /// from the root.
    func writeAttachment(_ data: Data, mime: String, at date: Date) throws -> String {
        guard let ext = Self.imageExtensions[mime.lowercased()] else { throw UnsupportedImage() }
        return try writeAttachment(data, extension: ext, at: date)
    }

    /// An attachment named for `date` as a pasted image is, with the extension the caller has checked, such as a recording's (M41.8).
    func writeAttachment(_ data: Data, extension ext: String, at date: Date) throws -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd HH.mm.ss"
        let stamp = formatter.string(from: date)
        for number in 1...999 {
            let path = "\(attachmentsFolder)/\(stamp)\(number == 1 ? "" : " \(number)").\(ext)"
            let url = root.appendingPathComponent(path)
            guard !FileManager.default.fileExists(atPath: url.path) else { continue }
            named(url)
            guard try writeNew(url, with: data) else { continue }
            return path
        }
        throw CocoaError(.fileWriteFileExists, userInfo: [NSFilePathErrorKey: attachmentsFolder])
    }

    /// Writes a note in `folder`, the root by default, named from `title` by `NoteName.clean`, and
    /// returns its id. A taken name gets the first free number: "Groceries 2.md". The note is
    /// empty unless an import gives it `text` (M24.10).
    func create(title: String, in folder: String = "", text: String = "") throws -> NoteID {
        guard !isEncryptedFolder(folder) else { throw EncryptedFolder(folder: folder) }
        try FileManager.default.createDirectory(at: folder.isEmpty ? root : root.appendingPathComponent(folder), withIntermediateDirectories: true)
        // A file that appears after the name is chosen keeps its bytes, and the note takes the next free name (M3-P2-2).
        for _ in 1...999 {
            let file = try freeName(NoteName.clean(title), in: folder)
            let id = NoteID(relativePath: folder.isEmpty ? file : folder + "/" + file)
            let url = try url(for: id)
            named(url)
            guard try writeNew(url, with: Data(text.utf8)) else { continue }
            departed.remove(id)
            return id
        }
        throw CocoaError(.fileWriteFileExists, userInfo: [NSFilePathErrorKey: root.appendingPathComponent(folder).path])
    }

    /// A new encrypted note, `<title>.md.age`, holding the age file the caller sealed, named as
    /// `create` names a note (M42.4).
    func createEncrypted(title: String, in folder: String = "", sealed: Data) throws -> NoteID {
        guard Age.isFile(sealed) else { throw EncryptedNote(id: NoteID(relativePath: folder)) }
        try FileManager.default.createDirectory(at: folder.isEmpty ? root : root.appendingPathComponent(folder), withIntermediateDirectories: true)
        for _ in 1...999 {
            let file = try freeName(NoteName.clean(title), in: folder, extension: "md.age")
            let id = NoteID(relativePath: folder.isEmpty ? file : folder + "/" + file)
            let url = try url(for: id)
            named(url)
            guard try writeNew(url, with: sealed) else { continue }
            departed.remove(id)
            return id
        }
        throw CocoaError(.fileWriteFileExists, userInfo: [NSFilePathErrorKey: root.appendingPathComponent(folder).path])
    }

    /// The file that makes a folder, and each folder below it, keep its notes encrypted (M42.4, D61).
    static let encryptedMarker = ".encrypted"

    /// Whether `folder`, a path from the root, or a folder above it holds `.encrypted`.
    nonisolated func isEncryptedFolder(_ folder: String) -> Bool {
        var parts = folder.split(separator: "/").map(String.init)
        while true {
            let here = parts.isEmpty ? root : root.appendingPathComponent(parts.joined(separator: "/"), isDirectory: true)
            if FileManager.default.fileExists(atPath: here.appendingPathComponent(Self.encryptedMarker).path) { return true }
            guard !parts.isEmpty else { return false }
            parts.removeLast()
        }
    }

    /// Writes `.encrypted` in `folder`, saying what it does to anyone who finds it.
    func markEncrypted(_ folder: String) throws {
        let url = (folder.isEmpty ? root : root.appendingPathComponent(folder, isDirectory: true)).appendingPathComponent(Self.encryptedMarker)
        guard !FileManager.default.fileExists(atPath: url.path) else { return }
        try replace(url, with: Data("Margin keeps each note in this folder, and in the folders inside it, encrypted.\n".utf8))
    }

    /// The file name `create` would give a note titled `title` in `folder` now, numbered when taken (M24.18).
    func freeNoteName(for title: String, in folder: String = "") throws -> String {
        try freeName(NoteName.clean(title), in: folder)
    }

    /// Dates a note's file as the app it came from last changed it, so the list orders imported notes as that app did (M24.111).
    func setModified(_ id: NoteID, _ date: Date) throws {
        try FileManager.default.setAttributes([.modificationDate: date], ofItemAtPath: try url(for: id).path)
    }

    struct OutsideFolder: LocalizedError {
        var errorDescription: String? { "A file's path would put it outside the folder it is imported into." }
    }

    /// A name in `folder` that neither a note nor a folder has: `name`, then "name 2" and up (M24.11).
    /// A TextBundle's note and the folder of its assets share it, and so does an imported folder.
    func freeBase(_ name: String, in folder: String = "") throws -> String {
        let directory = folder.isEmpty ? root : root.appendingPathComponent(folder)
        let taken = Set(((try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []).map { $0.lowercased() })
        for number in 1...999 {
            let base = number == 1 ? name : "\(name) \(number)"
            if !taken.contains(base.lowercased()), !taken.contains(base.lowercased() + ".md") { return base }
        }
        throw CocoaError(.fileWriteFileExists, userInfo: [NSFilePathErrorKey: directory.appendingPathComponent(name).path])
    }

    /// Makes a new folder for an import, named for what was chosen, and returns its path from the root (M24.11).
    func makeFolder(named name: String, in folder: String = "") throws -> String {
        let base = try freeBase(NoteName.clean(name), in: folder)
        let path = folder.isEmpty ? base : folder + "/" + base
        try FileManager.default.createDirectory(at: root.appendingPathComponent(path), withIntermediateDirectories: true)
        return path
    }

    /// Writes one imported file at `path` under `folder` (M24.11). A path that would leave the folder is refused, and so is one a file already has.
    func writeImported(_ data: Data, at path: String, under folder: String) throws {
        let names = path.components(separatedBy: "/")
        guard !names.contains(where: { $0.isEmpty || $0 == "." || $0 == ".." }) else { throw OutsideFolder() }
        let url = (folder.isEmpty ? root : root.appendingPathComponent(folder)).appendingPathComponent(path)
        guard !FileManager.default.fileExists(atPath: url.path) else { throw CocoaError(.fileWriteFileExists, userInfo: [NSFilePathErrorKey: url.path]) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try replace(url, with: data)
    }

    /// Copies an imported document into the attachments folder under its own name, numbered from 2
    /// when the name is taken, and returns its path from the root (M24.10). A package, as an RTFD
    /// document is, is copied whole. The file it came from is left where it was.
    func keepOriginal(_ source: URL) throws -> String {
        try FileManager.default.createDirectory(at: root.appendingPathComponent(attachmentsFolder), withIntermediateDirectories: true)
        let file = try freeName(NoteName.clean(source.deletingPathExtension().lastPathComponent), in: attachmentsFolder, extension: source.pathExtension)
        let path = attachmentsFolder + "/" + file
        try FileManager.default.copyItem(at: source, to: root.appendingPathComponent(path))
        return path
    }

    /// The first free file name for `name` in `folder`: "name.md", then "name 2.md" and up. A name
    /// taken in any case or Unicode form, or by an iCloud placeholder, counts as taken, except
    /// `except`, the file a rename is moving. Swift compares strings by canonical equivalence, so
    /// a decomposed name on disk matches a composed title.
    private func freeName(_ name: String, in folder: String, extension ext: String = "md", except: String? = nil) throws -> String {
        let directory = folder.isEmpty ? root : root.appendingPathComponent(folder)
        var taken = Set(try FileManager.default.contentsOfDirectory(atPath: directory.path).map { $0.lowercased() })
        if let except { taken.remove(except.lowercased()) }
        // `Plan.md` and `Plan.md.age` would both be titled Plan, so each takes the other's name too.
        let other = ext == "md" ? "md.age" : ext == "md.age" ? "md" : nil
        for number in 1...999 {
            let stem = number == 1 ? name : "\(name) \(number)"
            let file = stem + "." + ext
            let names = [file] + (other.map { [stem + "." + $0] } ?? [])
            if !names.contains(where: { taken.contains($0.lowercased()) || taken.contains(".\($0.lowercased()).icloud") }) { return file }
        }
        throw CocoaError(.fileWriteFileExists, userInfo: [NSFilePathErrorKey: directory.appendingPathComponent(name + "." + ext).path])
    }

    /// Moves a file to the user's Trash and returns where it went.
    static let systemTrash: @Sendable (URL) throws -> URL = { url in
        var location: NSURL?
        try FileManager.default.trashItem(at: url, resultingItemURL: &location)
        return (location as URL?) ?? url
    }

    /// Moves files to the Trash. Tests pass one that moves them into a temporary folder instead.
    private let trashItem: @Sendable (URL) throws -> URL

    /// Moves the note to the Trash under NSFileCoordinator and returns where it went, and forgets
    /// what Margin knew about it.
    func trash(_ id: NoteID) throws -> URL {
        let url = try url(for: id)
        var coordination: NSError?
        var outcome: Result<URL, any Error> = .failure(CocoaError(.fileWriteUnknown))
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forDeleting, error: &coordination) { url in
            outcome = Result { try trashItem(url) }
        }
        if let coordination { throw coordination }
        let location = try outcome.get()
        known[id] = nil
        departed.insert(id)
        return location
    }

    /// Moves a trashed note back into its folder, numbered when its name was taken meanwhile.
    func restore(_ id: NoteID, from location: URL) throws -> NoteID {
        let path = id.relativePath as NSString
        let folder = path.deletingLastPathComponent
        let name = path.lastPathComponent as NSString
        try FileManager.default.createDirectory(at: folder.isEmpty ? root : root.appendingPathComponent(folder), withIntermediateDirectories: true)
        let file = try freeName(name.deletingPathExtension, in: folder, extension: name.pathExtension)
        let restored = NoteID(relativePath: folder.isEmpty ? file : folder + "/" + file)
        try move(location, to: try url(for: restored))
        departed.remove(restored)
        return restored
    }

    /// Renames `id` inside its folder to the name `NoteName.clean` makes of `title`, numbered when
    /// another note has it, and returns the new id. What Margin knows about the note moves with
    /// it, so the next save neither conflicts nor loses its version.
    func rename(_ id: NoteID, to title: String) throws -> NoteID {
        let source = try url(for: id)
        let path = id.relativePath as NSString
        let folder = path.deletingLastPathComponent
        // An encrypted note keeps its `.md.age`, or its age file would sit under a plain note's name (M42.4).
        let file = try freeName(NoteName.clean(title), in: folder, extension: id.isEncrypted ? "md.age" : "md", except: path.lastPathComponent)
        guard file != path.lastPathComponent else { return id }
        let renamed = NoteID(relativePath: folder.isEmpty ? file : folder + "/" + file)
        try move(source, to: try url(for: renamed))
        moveAuthorship(from: id, to: renamed)
        known[renamed] = known[id]
        known[id] = nil
        departed.insert(id)
        departed.remove(renamed)
        return renamed
    }

    /// Moves a file under NSFileCoordinator. On APFS a move that changes only the case works too.
    private func move(_ source: URL, to destination: URL) throws {
        var coordination: NSError?
        var outcome: Result<Void, any Error> = .success(())
        let coordinator = NSFileCoordinator(filePresenter: nil)
        coordinator.coordinate(writingItemAt: source, options: .forMoving, writingItemAt: destination, options: .forReplacing, error: &coordination) { from, to in
            outcome = Result {
                try FileManager.default.moveItem(at: from, to: to)
                coordinator.item(at: from, didMoveTo: to)
            }
        }
        if let coordination { throw coordination }
        try outcome.get()
    }

    /// One note's text with its links to a renamed note pointing at the new name, and the digest
    /// of the bytes it was made from, so it is never written over a newer change.
    struct LinkUpdate: Sendable {
        let note: NoteID
        let text: String
        let count: Int
        let shape: TextShape
        let digest: Digest
    }

    /// A note as read for a rename across notes (M22.5): its text, and what `apply` needs to
    /// write the renamed text back.
    struct RenameSource: Sendable {
        let note: NoteID
        let text: String
        let shape: TextShape
        let digest: Digest
    }

    /// Reads each of `ids` for a rename. A note that cannot be read, or that opens read-only, is
    /// left out.
    func renameSources(_ ids: [NoteID]) -> [RenameSource] {
        ids.compactMap { id in
            guard let url = try? url(for: id), let data = try? coordinatedRead(url) else { return nil }
            let decoded = TextCodec.decode(data)
            guard decoded.readOnlyReason == nil else { return nil }
            return RenameSource(note: id, text: decoded.text, shape: decoded.shape, digest: TextCodec.digest(data))
        }
    }

    /// Reads each note in `after` that mentions the old title and rewrites its links to `new`.
    /// `before` is the list in which `old` still exists. A note that cannot be read, or that opens
    /// read-only, is left out.
    /// The notes of `metas` whose file changed since they were listed, which the index may not
    /// have read again yet. A stat each, where a link update would read each note (M3-P2-6).
    func changed(since metas: [NoteMeta]) -> Set<NoteID> {
        Set(metas.compactMap { meta in
            guard !meta.isPlaceholder, let url = try? url(for: meta.id) else { return nil }
            let modified = try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            return modified == meta.modified ? nil : meta.id
        })
    }

    func linkUpdates(from old: NoteID, to new: NoteID, before: [NoteMeta], after: [NoteMeta], among candidates: Set<NoteID>? = nil) -> [LinkUpdate] {
        let title = ((old.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
        let mentions = [title, title.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? title]
        var updates: [LinkUpdate] = []
        // Only the notes the index says may name the old title are read, so a save waits behind fewer reads (M3-P2-6).
        for meta in after where !meta.isPlaceholder && !meta.id.isEncrypted && candidates?.contains(meta.id) != false {
            guard let url = try? url(for: meta.id), let data = try? coordinatedRead(url) else { continue }
            let decoded = TextCodec.decode(data)
            guard decoded.readOnlyReason == nil, mentions.contains(where: { decoded.text.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive]) != nil }) else { continue }
            let result = LinkRewrite.rewrite(decoded.text, in: meta.id, from: old, to: new, before: before, after: after)
            if result.count > 0 {
                updates.append(LinkUpdate(note: meta.id, text: result.text, count: result.count, shape: decoded.shape, digest: TextCodec.digest(data)))
            }
        }
        return updates
    }

    /// Reads each note in `notes` but `skipped` that mentions `target`'s title and points its links
    /// to `target`'s heading `old` at `new` (M16.8). A note that cannot be read, or that opens
    /// read-only, is left out.
    func headingLinkUpdates(target: NoteID, from old: String, to new: String, among notes: [NoteMeta], except skipped: NoteID) -> [LinkUpdate] {
        let title = ((target.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
        let mentions = [title, title.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? title]
        var updates: [LinkUpdate] = []
        for meta in notes where !meta.isPlaceholder && !meta.id.isEncrypted && meta.id != skipped {
            guard let url = try? url(for: meta.id), let data = try? coordinatedRead(url) else { continue }
            let decoded = TextCodec.decode(data)
            guard decoded.readOnlyReason == nil, mentions.contains(where: { decoded.text.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive]) != nil }) else { continue }
            let edits = HeadingRewrite.edits(in: decoded.text, of: meta.id, target: target, from: old, to: new, among: notes)
            if !edits.isEmpty {
                updates.append(LinkUpdate(note: meta.id, text: HeadingRewrite.applying(edits, to: decoded.text), count: edits.count, shape: decoded.shape, digest: TextCodec.digest(data)))
            }
        }
        return updates
    }

    /// The notes whose links point into a section that moved from `origin` to `new` (M24.18), each
    /// with its text after `SectionMove.retarget`, as `headingLinkUpdates` reads them.
    func sectionLinkUpdates(origin: NoteID, moved: [String], to new: NoteID, among notes: [NoteMeta], except skipped: NoteID) -> [LinkUpdate] {
        let title = ((origin.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
        let mentions = [title, title.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? title]
        var updates: [LinkUpdate] = []
        for meta in notes where !meta.isPlaceholder && !meta.id.isEncrypted && meta.id != skipped && meta.id != new {
            guard let url = try? url(for: meta.id), let data = try? coordinatedRead(url) else { continue }
            let decoded = TextCodec.decode(data)
            guard decoded.readOnlyReason == nil, mentions.contains(where: { decoded.text.range(of: $0, options: [.caseInsensitive, .diacriticInsensitive]) != nil }) else { continue }
            let edits = SectionMove.retarget(in: decoded.text, of: meta.id, origin: origin, moved: moved, to: new, among: notes)
            if !edits.isEmpty {
                updates.append(LinkUpdate(note: meta.id, text: HeadingRewrite.applying(edits, to: decoded.text), count: edits.count, shape: decoded.shape, digest: TextCodec.digest(data)))
            }
        }
        return updates
    }

    /// Writes one link update as an outside edit, so an open note shows it through the usual
    /// reload, after a snapshot of the old text. Returns false without writing when the note
    /// changed on disk since the update was read.
    func apply(_ update: LinkUpdate) throws -> Bool {
        guard !update.note.isEncrypted else { throw EncryptedNote(id: update.note) }
        let url = try url(for: update.note)
        let disk = try coordinatedRead(url)
        guard TextCodec.digest(disk) == update.digest else { return false }
        keepSnapshot(of: update.note, previous: disk)
        try replace(url, with: TextCodec.encode(update.text, as: update.shape))
        return true
    }

    func keepSnapshot(of id: NoteID, previous: Data) {
        if let snapshots {
            do {
                try snapshots.snapshotIfDue(id, previous: previous)
            } catch {
                Logger(subsystem: "com.tayler.margin", category: "snapshots").error("no snapshot of \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            }
        }
    }

    enum SaveOutcome: Equatable, Sendable {
        /// `conflictCopy` names the copy of an outside edit the save would have replaced.
        case written(Digest, conflictCopy: NoteID? = nil)
        /// The text matches what Margin last read or wrote, so nothing touched the disk.
        case unchanged
        /// A newer version of this note was already written, or Margin renamed it or moved it to the Trash.
        case stale
        case readOnly
    }

    func write(_ id: NoteID, text: String, version: Int, at date: Date = Date()) throws -> SaveOutcome {
        // Only sealed bytes reach an encrypted note, through writeEncrypted (M42.31).
        guard !id.isEncrypted else { throw EncryptedNote(id: id) }
        return try save(id, text: text, sealed: nil, version: version, at: date)
    }

    /// Writes an encrypted note's new age file under a save's checks. Nil `sealed` is a save of the
    /// text the file already holds, which moves only the version, since each encryption gives new
    /// bytes and the plaintext is the caller's to compare (M42.31).
    func writeEncrypted(_ id: NoteID, sealed: Data?, version: Int, at date: Date = Date()) throws -> SaveOutcome {
        guard id.isEncrypted, sealed.map(Age.isFile) != false else { throw EncryptedNote(id: id) }
        return try save(id, text: nil, sealed: sealed, version: version, at: date)
    }

    private func save(_ id: NoteID, text: String?, sealed: Data?, version: Int, at date: Date) throws -> SaveOutcome {
        if departed.contains(id) { return .stale }
        let url = try url(for: id)
        let current = known[id] ?? Known(text: nil, shape: TextShape(encoding: .utf8, hasBOM: false, lineEnding: .lf, endsWithNewline: true), version: 0, readOnly: false)
        if current.readOnly { return .readOnly }
        if version <= current.version { return .stale }
        let same: Bool
        if let text, let last = current.text {
            // Bytes, not String ==, which calls "e" plus U+0301 equal to "é" and would drop that edit.
            same = text.utf8.elementsEqual(last.utf8)
        } else {
            same = text == nil && sealed == nil
        }
        if same {
            known[id]?.version = version
            return .unchanged
        }
        let data = sealed ?? TextCodec.encode(text ?? "", as: current.shape)
        var copy: NoteID?
        if FileManager.default.fileExists(atPath: url.path) {
            // The watcher can deliver an outside edit after this save, so the disk is checked here.
            let disk = try coordinatedRead(url)
            if TextCodec.digest(disk) != current.digest {
                copy = try writeConflictCopy(of: id, data: disk, at: date)
            }
            if let snapshots {
                do {
                    try snapshots.snapshotIfDue(id, previous: disk)
                } catch {
                    Logger(subsystem: "com.tayler.margin", category: "snapshots").error("no snapshot of \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
                }
            }
        }
        try replace(url, with: data)
        known[id] = Known(text: text ?? TextCodec.decode(data).text, shape: current.shape, version: version, readOnly: false, digest: TextCodec.digest(data), inode: inode(of: url))
        return .written(TextCodec.digest(data), conflictCopy: copy)
    }

    /// Writes a note's first bytes, or returns false and writes nothing when its name is taken. An
    /// encrypted note takes only an age file (M42.31).
    func writeNewNote(_ id: NoteID, bytes: Data) throws -> Bool {
        guard !id.isEncrypted || Age.isFile(bytes) else { throw EncryptedNote(id: id) }
        let folder = (id.relativePath as NSString).deletingLastPathComponent
        guard id.isEncrypted || !isEncryptedFolder(folder) else { throw EncryptedFolder(folder: folder) }
        return try writeNew(url(for: id), with: bytes)
    }

    /// Deletes a note for good once Encrypt Note or Decrypt Note has written its new file, since the
    /// Trash would keep the words in the clear (M42.31).
    /// With `digest`, only while the file still holds the bytes that hash to it, so an edit that
    /// landed after the caller read it is kept (M42.F2).
    func erase(_ id: NoteID, ifStill digest: Digest? = nil) throws {
        let url = try url(for: id)
        var coordination: NSError?
        var outcome: Result<Void, any Error> = .success(())
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forDeleting, error: &coordination) { url in
            outcome = Result {
                if let digest, TextCodec.digest(try Data(contentsOf: url)) != digest { throw ChangedMeanwhile() }
                try FileManager.default.removeItem(at: url)
            }
        }
        if let coordination { throw coordination }
        try outcome.get()
        known[id] = nil
        departed.insert(id)
    }

    /// Deletes every snapshot of a note, as Encrypt Note does with the ones that hold its words in the clear.
    func forgetSnapshots(of id: NoteID) throws {
        try snapshots?.forget(id)
    }

    /// The file for `id`. Ids arrive from the page, and an empty one names the root itself, which
    /// replaceItemAt would swap for a file. So every name must be plain and the deepest existing
    /// part of the path must resolve, through symlinks, to a place inside the root.
    nonisolated func url(for id: NoteID) throws -> URL {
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

    /// Writes a new file, or returns false and writes nothing when a file is there by the time it
    /// lands. The rename refuses an existing name in the same step that makes it, so no file
    /// another app writes meanwhile is replaced.
    private func writeNew(_ url: URL, with data: Data) throws -> Bool {
        let folder = url.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var coordination: NSError?
        var outcome: Result<Bool, any Error> = .success(false)
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: [], error: &coordination) { url in
            outcome = Result {
                let temporary = folder.appendingPathComponent(".\(url.lastPathComponent).margin-\(UUID().uuidString)")
                defer { try? FileManager.default.removeItem(at: temporary) }
                try data.write(to: temporary)
                guard renamex_np(temporary.path, url.path, UInt32(RENAME_EXCL)) != 0 else { return true }
                guard errno == EEXIST else { throw CocoaError(.fileWriteUnknown, userInfo: [NSFilePathErrorKey: url.path, NSUnderlyingErrorKey: POSIXError(POSIXErrorCode(rawValue: errno) ?? .EIO)]) }
                return false
            }
        }
        if let coordination { throw coordination }
        return try outcome.get()
    }

    /// Writes a temporary file in the same folder, then swaps it in with replaceItemAt, which
    /// keeps the original's creation date, Finder tags and extended attributes.
    func replace(_ url: URL, with data: Data) throws {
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

    /// What a batch of changed paths means for the notes: the notes now on disk there, with
    /// their text for the index, and the relative paths that are gone, each a note or a folder.
    struct FolderChanges: Sendable {
        var updated: [IndexableNote] = []
        var gone: Set<String> = []
        /// Notes iCloud keeps only in the cloud, listed without reading them, so the index keeps
        /// their text until they are here.
        var waiting: [NoteMeta] = []
    }

    struct IndexableNote: Sendable {
        let meta: NoteMeta
        let text: String
    }

    func changes(at paths: [String]) -> FolderChanges {
        var changes = FolderChanges()
        var resolved: [String] = []
        for path in paths {
            guard let relative = relativePath(of: path) else { continue }
            // Resolving the path spells its name as the folder does, so after a rename that only
            // changed the case, the reported spelling names a note that is gone.
            let reported = (path as NSString).lastPathComponent.precomposedStringWithCanonicalMapping
            let name = (relative as NSString).lastPathComponent
            if name != reported, name.lowercased() == reported.lowercased() {
                let folder = (relative as NSString).deletingLastPathComponent
                changes.gone.insert(folder.isEmpty ? reported : folder + "/" + reported)
            }
            resolved.append(relative)
        }
        for relative in Set(resolved.map { placeholderTarget($0) ?? $0 }) {
            let url = root.appendingPathComponent(relative)
            var isDirectory: ObjCBool = false
            guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory) else {
                if let meta = placeholderMeta(relative) {
                    changes.updated.append(IndexableNote(meta: meta, text: ""))
                } else {
                    changes.gone.insert(relative)
                }
                continue
            }
            let metas: [NoteMeta]
            if isDirectory.boolValue {
                metas = isInSkippedFolder(relative) ? [] : (try? scan(from: url)) ?? []
            } else if isNotePath(relative), let values = try? url.resourceValues(forKeys: Self.scanKeys), values.isRegularFile == true {
                metas = [Self.meta(NoteID(relativePath: relative), values)]
            } else {
                metas = []
            }
            for meta in metas {
                let file = root.appendingPathComponent(meta.id.relativePath)
                if isDataless(file) {
                    changes.waiting.append(meta)
                    continue
                }
                // An encrypted note joins the index by its name alone (M42.3).
                if meta.id.isEncrypted {
                    changes.updated.append(IndexableNote(meta: meta, text: ""))
                    continue
                }
                guard let data = try? Data(contentsOf: file) else { continue }
                changes.updated.append(IndexableNote(meta: meta, text: TextCodec.decode(data).text))
            }
        }
        return changes
    }

    /// Whether a note's bytes are on this Mac, so opening it reads at once.
    func isHere(_ id: NoteID) -> Bool {
        guard let url = try? url(for: id), FileManager.default.fileExists(atPath: url.path) else { return false }
        return !isDataless(url)
    }

    /// The list row snippet for a note, about as many characters as a 248-point row shows.
    /// Reads the file as it is now, so it can run before the note was ever opened. Nil when the
    /// file cannot be read or has no body.
    func snippet(_ id: NoteID, query: String) -> Snippet? {
        guard let url = try? url(for: id), !isDataless(url), let data = try? Data(contentsOf: url) else { return nil }
        return Snippet.forRow(body: TextCodec.decode(data).text, query: query, title: ((id.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension)
    }

    func pruneSnapshots() throws {
        try snapshots?.prune()
    }

    private static func meta(_ id: NoteID, _ values: URLResourceValues) -> NoteMeta {
        let file = id.relativePath as NSString
        return NoteMeta(
            id: id,
            title: id.isEncrypted ? String(file.lastPathComponent.dropLast(".md.age".count)) : (file.lastPathComponent as NSString).deletingPathExtension,
            folder: file.deletingLastPathComponent,
            modified: values.contentModificationDate ?? .distantPast,
            size: values.fileSize ?? 0,
            created: values.creationDate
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
