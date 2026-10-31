import Foundation
import OSLog

private let log = Logger(subsystem: "com.tayler.margin", category: "model")

/// Holds the notes folder, its notes, and the open note, and asks the editor to show it.
@MainActor final class AppModel {
    private let editor: any EditorChannel
    private let settings: AppSettings
    private(set) var store: NoteStore?
    private(set) var notes: [NoteMeta] = []
    private(set) var openNote: NoteID?
    /// The open note's file is gone from disk. The page keeps the text until the next save.
    private var openNoteDeleted = false
    /// The open note is still in iCloud. It opens with its text once the file arrives.
    private var downloading: NoteID?
    /// The clock conflict copies are named by, so tests can fix it.
    var now: () -> Date = Date.init
    /// Counts openings. A save carries the epoch of the opening it came from.
    private(set) var epoch = 0
    private(set) var snapshotsRoot = SnapshotStore.standardRoot
    let index = NoteIndex()
    private var watcher: FolderWatcher?
    private var watching: Task<Void, Never>?
    /// What the search field holds, and the notes the list shows for it.
    private(set) var query = ""
    private(set) var results: [NoteMeta] = []
    /// Called whenever `results` changes.
    var onResultsChanged: (() -> Void)?
    /// Called after the editor shows a note.
    var onOpened: ((NoteID) -> Void)?

    /// Filters the list. An empty query lists every note from the folder scan, most recently
    /// modified first, so the list fills before the index finishes. A search that a newer one
    /// overtook does not touch the results.
    func search(_ text: String) async {
        query = text
        let found = text.isEmpty ? Self.newestFirst(notes) : await index.search(text)
        guard query == text else { return }
        results = found
        onResultsChanged?()
    }

    private static func newestFirst(_ notes: [NoteMeta]) -> [NoteMeta] {
        notes.sorted { a, b in a.modified != b.modified ? a.modified > b.modified : a.id.relativePath < b.id.relativePath }
    }

    /// Called when there is no notes folder yet, with the folder to suggest.
    var onNeedsFolder: ((URL) -> Void)?
    var onFolderReady: (() -> Void)?

    init(editor: any EditorChannel, settings: AppSettings) {
        self.editor = editor
        self.settings = settings
    }

    /// `askEvenIfSaved` always shows the folder question, suggesting `override` when there is
    /// one, so a first-run test never points at the real ~/Documents/Margin.
    func start(override: URL?, askEvenIfSaved: Bool) {
        if let override, askEvenIfSaved {
            snapshotsRoot = override.appendingPathComponent(".margin-snapshots", isDirectory: true)
            onNeedsFolder?(override)
            return
        }
        let saved = askEvenIfSaved ? nil : settings.notesRootPath
        if let override { snapshotsRoot = override.appendingPathComponent(".margin-snapshots", isDirectory: true) }
        switch NotesLocation.resolve(override: override, saved: saved, home: FileManager.default.homeDirectoryForCurrentUser) {
        case .folder(let folder): Task { await use(folder) }
        case .ask(let suggested): onNeedsFolder?(suggested)
        }
    }

    /// Creates the folder if it is missing, remembers it unless `remember` is false, and opens it.
    func choose(_ folder: URL, remember: Bool) async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if remember { settings.notesRootPath = folder.path }
        await use(folder)
    }

    func open(_ id: NoteID) async {
        guard let store else { return }
        if openNote != nil, await flush()?.outcome == .failed {
            log.error("kept \(self.openNote?.relativePath ?? "", privacy: .public) open, because its unsaved text could not be written")
            return
        }
        do {
            let note = try await store.read(id)
            if openNote != nil, await flush()?.outcome == .failed {
                log.error("kept \(self.openNote?.relativePath ?? "", privacy: .public) open, because text typed during the read could not be written")
                return
            }
            openNote = id
            openNoteDeleted = false
            epoch += 1
            downloading = nil
            try await editor.send(.openDocument(OpenDocument(id: id, epoch: epoch, text: note.text, profile: .all, readOnly: note.readOnlyReason)))
            log.notice("opened \(id.relativePath, privacy: .public)")
            onOpened?(id)
        } catch let missing as NotDownloaded {
            openNote = missing.id
            openNoteDeleted = false
            epoch += 1
            downloading = missing.id
            log.notice("waiting for \(missing.id.relativePath, privacy: .public) to download")
            _ = try? await editor.send(.openDocument(OpenDocument(id: missing.id, epoch: epoch, text: "", profile: .all, readOnly: "Margin is downloading this note from iCloud.")))
            onOpened?(missing.id)
        } catch {
            log.error("could not open \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    /// Writes a save the editor posted, only for the open note and the opening it came from, so a
    /// page that names another file, or a late save from an earlier opening, cannot write.
    /// The result is the page's answer, so it marks text saved only when it is on disk.
    @discardableResult
    func save(_ save: Save) async -> SaveResult {
        guard let store else { return SaveResult(outcome: .failed, reason: "Margin has no notes folder yet.") }
        guard save.id == openNote, save.epoch == epoch else {
            log.error("dropped a save for \(save.id.relativePath, privacy: .public) from epoch \(save.epoch), which is not the open note's epoch \(self.epoch)")
            return SaveResult(outcome: .stale)
        }
        do {
            switch try await store.write(save.id, text: save.text, version: save.version, at: now()) {
            case .written(_, let copy):
                log.notice("saved \(save.id.relativePath, privacy: .public) version \(save.version)")
                if let copy { await keptDiskVersion(of: save.id, as: copy) }
                return SaveResult(outcome: .written)
            case .unchanged: return SaveResult(outcome: .unchanged)
            case .stale: return SaveResult(outcome: .stale)
            case .readOnly: return SaveResult(outcome: .readOnly, reason: "This note is open read-only, so Margin did not save it.")
            }
        } catch {
            log.error("could not save \(save.id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            return SaveResult(outcome: .failed, reason: error.localizedDescription)
        }
    }

    /// Asks the editor for unsaved text, writes it, and tells the page what happened. Returns nil
    /// when there was nothing to write. Gives up after `timeout` at each step, so quit and panel
    /// close never hang on a stuck web view.
    @discardableResult
    func flush(timeout: Duration = .seconds(2)) async -> SaveResult? {
        guard openNote != nil, let result = await within(timeout, "flush", { try await self.requestFlush() }) ?? nil else { return nil }
        let saved = await save(Save(id: result.id, epoch: result.epoch, version: result.version, text: result.text))
        let report = SaveReport(epoch: result.epoch, version: result.version, outcome: saved.outcome, reason: saved.reason)
        _ = await within(timeout, "saveReport") { _ = try await self.editor.send(.saveReport(report)) }
        return saved
    }

    @MainActor private final class Once {
        var done = false
    }

    /// Runs `work` and returns nil if it throws or takes longer than `timeout`.
    private func within<T: Sendable>(_ timeout: Duration, _ name: String, _ work: @escaping @MainActor () async throws -> T) async -> T? {
        await withCheckedContinuation { (continuation: CheckedContinuation<T?, Never>) in
            let once = Once()
            let finish = { @MainActor (result: T?) in
                guard !once.done else { return }
                once.done = true
                continuation.resume(returning: result)
            }
            Task { @MainActor in
                do {
                    finish(try await work())
                } catch {
                    log.error("\(name, privacy: .public) failed: \(String(describing: error), privacy: .public)")
                    finish(nil)
                }
            }
            Task { @MainActor in
                try? await Task.sleep(for: timeout)
                if !once.done { log.error("\(name, privacy: .public) timed out after \(timeout)") }
                finish(nil)
            }
        }
    }

    private func requestFlush() async throws -> FlushResult? {
        guard let reply = try await editor.send(.flush), !(reply is NSNull) else { return nil }
        return try decodeReply(FlushResult.self, from: reply)
    }

    /// Starts the folder watcher before the scan, so a change made during the scan still arrives.
    private func watch(_ folder: URL, store: NoteStore) async {
        await stopWatching()
        guard let watcher = FolderWatcher(root: folder) else {
            log.error("could not watch \(folder.path, privacy: .public)")
            return
        }
        self.watcher = watcher
        watching = Task { [weak self] in
            for await events in watcher.events {
                await self?.apply(events, from: store)
            }
        }
    }

    /// Follows the open note to its new path when its file turns up there, by inode, and marks it
    /// deleted when its path is gone and no rename explains it. A rename that arrives in two
    /// deliveries is followed on the second.
    private func openNoteLeft(_ open: NoteID, gone: Bool, candidates: [NoteID]) async {
        guard let store, gone || openNoteDeleted else { return }
        if let moved = await store.movedNote(open, among: candidates), moved != open {
            await store.move(open, to: moved)
            openNote = moved
            openNoteDeleted = false
            log.notice("followed \(open.relativePath, privacy: .public) to \(moved.relativePath, privacy: .public)")
            _ = try? await editor.send(.noteMoved(NoteMoved(from: open, to: moved)))
            onOpened?(moved)
        } else if gone, !openNoteDeleted {
            openNoteDeleted = true
            _ = try? await editor.send(.markDeleted(MarkDeleted(id: open)))
        }
    }

    private func keptDiskVersion(of id: NoteID, as copy: NoteID) async {
        let name = (copy.relativePath as NSString).lastPathComponent
        log.notice("kept the disk version of \(id.relativePath, privacy: .public) as \(name, privacy: .public)")
        _ = try? await editor.send(.notice(Notice(text: "Kept the disk version as \(name)")))
    }

    /// Shows an outside change to the open note in place. When the page holds unsaved text, the
    /// disk version goes to a conflict copy first, then the page's text is saved to the note.
    /// The store takes the outside edit as the note's base only once the page or a copy holds it.
    private func reloadOpenNote() async {
        guard let store, let id = openNote else { return }
        do {
            guard let external = try await store.readOutsideEdit(id), openNote == id else { return }
            let reply = try await editor.send(.applyExternalText(ApplyExternalText(id: id, text: external.text)))
            if try decodeReply(ApplyResult.self, from: reply ?? NSNull()).applied {
                await store.adopt(external, for: id)
            } else {
                let copy = try await store.writeConflictCopy(of: id, data: external.data, at: now())
                await store.adopt(external, for: id)
                await flush()
                await keptDiskVersion(of: id, as: copy)
            }
        } catch {
            log.error("could not show the outside edit to \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    /// Stops the watcher and waits for a delivery it is applying, so nothing lands afterwards.
    func stopWatching() async {
        watcher?.stop()
        watching?.cancel()
        await watching?.value
        watcher = nil
        watching = nil
    }

    /// Applies one delivery to the current folder. Tests call it to deliver a rescan, which
    /// FSEvents sends only after it drops events.
    func apply(_ events: FolderEvents) async {
        guard let store else { return }
        await apply(events, from: store)
    }

    /// Brings the notes and the index in line with what changed on disk, then refreshes the list.
    /// Dropped events mean a full rescan, which also drops notes that are gone.
    private func apply(_ events: FolderEvents, from store: NoteStore) async {
        guard self.store === store else { return }
        if events.rescan {
            guard let scanned = try? await store.scan(), self.store === store else { return }
            let kept = Set(scanned.map(\.id))
            let before = Set(notes.map(\.id))
            for meta in notes where !kept.contains(meta.id) { await index.remove(meta.id) }
            notes = scanned
            await index.build(root: store.root, notes: scanned)
            if let open = openNote {
                await openNoteLeft(open, gone: !kept.contains(open), candidates: scanned.map(\.id).filter { !before.contains($0) })
            }
            if let open = openNote, kept.contains(open) { await reloadOpenNote() }
        } else {
            let changes = await store.changes(at: events.paths)
            guard self.store === store else { return }
            let gone = Set(notes.filter { note in
                changes.gone.contains { note.id.relativePath == $0 || note.id.relativePath.hasPrefix($0 + "/") }
            }.map(\.id))
            for id in gone { await index.remove(id) }
            var byID = Dictionary(notes.filter { !gone.contains($0.id) }.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            for note in changes.updated {
                byID[note.meta.id] = note.meta
                await index.update(note.meta, text: note.text)
            }
            notes = Array(byID.values)
            let updated = changes.updated.map(\.meta.id)
            if let open = openNote {
                let isGone = changes.gone.contains { open.relativePath == $0 || open.relativePath.hasPrefix($0 + "/") }
                await openNoteLeft(open, gone: isGone, candidates: updated)
            }
            if let open = openNote, updated.contains(open) {
                openNoteDeleted = false
                await reloadOpenNote()
            }
        }
        if let pending = downloading, openNote == pending, notes.contains(where: { $0.id == pending && !$0.isPlaceholder }) {
            await open(pending)
        }
        await search(query)
    }

    private func use(_ folder: URL) async {
        let store = NoteStore(root: folder, snapshots: SnapshotStore(root: snapshotsRoot))
        self.store = store
        openNote = nil
        onFolderReady?()
        do {
            try await store.pruneSnapshots()
        } catch {
            log.error("could not prune snapshots: \(String(describing: error), privacy: .public)")
        }
        await watch(folder, store: store)
        do {
            notes = try await store.scan()
            await search(query)
            if let recent = notes.max(by: { $0.modified < $1.modified }) { await open(recent.id) }
            await index.build(root: folder, notes: notes)
            if !query.isEmpty { await search(query) }
        } catch {
            log.error("could not scan \(folder.path, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }
}
