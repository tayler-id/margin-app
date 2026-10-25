import Foundation
import OSLog

private let log = Logger(subsystem: "com.tayler.margin", category: "model")

/// Holds the notes folder, its notes, and the open note, and asks the editor to show it.
@MainActor final class AppModel {
    private let editor: EditorHost
    private let settings: AppSettings
    private(set) var store: NoteStore?
    private(set) var notes: [NoteMeta] = []
    private(set) var openNote: NoteID?
    /// Called when there is no notes folder yet, with the folder to suggest.
    var onNeedsFolder: ((URL) -> Void)?
    var onFolderReady: (() -> Void)?

    init(editor: EditorHost, settings: AppSettings) {
        self.editor = editor
        self.settings = settings
    }

    func start(override: URL?, askEvenIfSaved: Bool) {
        let saved = askEvenIfSaved ? nil : settings.notesRootPath
        switch NotesLocation.resolve(override: override, saved: saved, home: FileManager.default.homeDirectoryForCurrentUser) {
        case .folder(let folder): use(folder)
        case .ask(let suggested): onNeedsFolder?(suggested)
        }
    }

    /// Creates the folder if it is missing, remembers it unless `remember` is false, and opens it.
    func choose(_ folder: URL, remember: Bool) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if remember { settings.notesRootPath = folder.path }
        use(folder)
    }

    func open(_ id: NoteID) async {
        guard let store else { return }
        do {
            let note = try await store.read(id)
            try await editor.send(.openDocument(OpenDocument(id: id, text: note.text, profile: .all, readOnly: note.readOnlyReason)))
            openNote = id
            log.notice("opened \(id.relativePath, privacy: .public)")
        } catch {
            log.error("could not open \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    private func use(_ folder: URL) {
        let store = NoteStore(root: folder)
        self.store = store
        onFolderReady?()
        Task {
            do {
                notes = try await store.scan()
                if let recent = notes.max(by: { $0.modified < $1.modified }) { await open(recent.id) }
            } catch {
                log.error("could not scan \(folder.path, privacy: .public): \(String(describing: error), privacy: .public)")
            }
        }
    }
}
