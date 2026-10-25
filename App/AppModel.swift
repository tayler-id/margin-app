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
    private(set) var snapshotsRoot = SnapshotStore.standardRoot
    let index = NoteIndex()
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
        if openNote != nil { await flush() }
        do {
            let note = try await store.read(id)
            openNote = id
            try await editor.send(.openDocument(OpenDocument(id: id, text: note.text, profile: .all, readOnly: note.readOnlyReason)))
            log.notice("opened \(id.relativePath, privacy: .public)")
        } catch {
            log.error("could not open \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    /// Writes a save the editor posted, only for the open note, so a page that names another
    /// file cannot write it.
    func save(_ save: Save) async {
        guard let store else { return }
        guard save.id == openNote else {
            log.error("dropped a save for \(save.id.relativePath, privacy: .public), which is not the open note")
            return
        }
        do {
            if case .written = try await store.write(save.id, text: save.text, version: save.version) {
                log.notice("saved \(save.id.relativePath, privacy: .public) version \(save.version)")
            }
        } catch {
            log.error("could not save \(save.id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    /// Asks the editor for unsaved text and writes it. Gives up after `timeout`, so quit and
    /// panel close never hang on a stuck web view.
    func flush(timeout: Duration = .seconds(2)) async {
        guard openNote != nil, let result = await requestFlush(within: timeout) else { return }
        await save(Save(id: result.id, version: result.version, text: result.text))
    }

    @MainActor private final class Once {
        var done = false
    }

    private func requestFlush(within timeout: Duration) async -> FlushResult? {
        await withCheckedContinuation { (continuation: CheckedContinuation<FlushResult?, Never>) in
            let once = Once()
            let finish = { @MainActor (result: FlushResult?) in
                guard !once.done else { return }
                once.done = true
                continuation.resume(returning: result)
            }
            Task { @MainActor in
                do {
                    finish(try await self.requestFlush())
                } catch {
                    log.error("flush failed: \(String(describing: error), privacy: .public)")
                    finish(nil)
                }
            }
            Task { @MainActor in
                try? await Task.sleep(for: timeout)
                if !once.done { log.error("flush timed out after \(timeout)") }
                finish(nil)
            }
        }
    }

    private func requestFlush() async throws -> FlushResult? {
        guard let reply = try await editor.send(.flush), !(reply is NSNull) else { return nil }
        return try JSONDecoder().decode(FlushResult.self, from: JSONSerialization.data(withJSONObject: reply))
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
            if let recent = notes.max(by: { $0.modified < $1.modified }) { await open(recent.id) }
            await index.build(root: folder, notes: notes)
        } catch {
            log.error("could not scan \(folder.path, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }
}
