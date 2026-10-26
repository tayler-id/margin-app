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
    /// Counts openings. A save carries the epoch of the opening it came from.
    private(set) var epoch = 0
    private(set) var snapshotsRoot = SnapshotStore.standardRoot
    let index = NoteIndex()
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
            epoch += 1
            try await editor.send(.openDocument(OpenDocument(id: id, epoch: epoch, text: note.text, profile: .all, readOnly: note.readOnlyReason)))
            log.notice("opened \(id.relativePath, privacy: .public)")
            onOpened?(id)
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
            switch try await store.write(save.id, text: save.text, version: save.version) {
            case .written:
                log.notice("saved \(save.id.relativePath, privacy: .public) version \(save.version)")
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
