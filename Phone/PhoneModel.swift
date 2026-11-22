import Foundation
import Observation

/// The phone's notes: the folder, its list newest first and a search over it (M37.3, D53).
@MainActor
@Observable
final class PhoneModel {
    private let access: FolderAccess
    private let index = NoteIndex()
    private var store: NoteStore?
    private var all: [NoteMeta] = []
    /// The folder whose security scope is open, closed when another takes its place.
    private var scoped: URL?
    private var folder: URL?
    private(set) var shown: [NoteMeta] = []
    private(set) var folderName: String?
    /// A line for the user, such as that a note is still downloading from iCloud.
    private(set) var notice: String?
    /// Counts the folder's changes, so a screen waiting on a download tries again when one arrives.
    private(set) var revision = 0
    private let makeStore: (URL) -> NoteStore
    private var presenter: FolderPresenter?
    /// The editor a note was last shown in, told when another device changes that note.
    private weak var editor: PhoneEditor?
    private(set) var query = ""
    /// Why the folder the user chose did not open.
    private(set) var problem: String?
    /// The note a screen waits on while iCloud sends it.
    private(set) var waitingFor: NoteID?
    private let scope: SecurityScope
    /// Counts folders opened, so the screens go back to the list when the folder changes.
    private(set) var openings = 0

    init(access: FolderAccess, scope: SecurityScope = .system, makeStore: @escaping (URL) -> NoteStore = { NoteStore(root: $0) }) {
        self.access = access
        self.scope = scope
        self.makeStore = makeStore
    }

    /// Opens the folder kept from an earlier launch, if any. A Debug build launched with
    /// `-MarginPhoneNotesRoot <path>` opens that folder instead, for `make phone-shot`.
    func start() async {
        #if DEBUG
        if let path = UserDefaults.standard.string(forKey: "MarginPhoneNotesRoot") {
            try? await open(URL(fileURLWithPath: path, isDirectory: true))
            return
        }
        // `-MarginPhoneSeedNotes <path>` copies that folder into the app's own and opens the copy, for the UI tests.
        if let seed = UserDefaults.standard.string(forKey: "MarginPhoneSeedNotes"),
           let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            let copy = documents.appendingPathComponent("Notes", isDirectory: true)
            try? FileManager.default.removeItem(at: copy)
            try? FileManager.default.copyItem(at: URL(fileURLWithPath: seed, isDirectory: true), to: copy)
            try? await open(copy)
            return
        }
        #endif
        guard let (folder, stale) = access.resolve() else { return }
        do {
            try await open(folder, keep: stale)
        } catch {
            // A stale bookmark that cannot be written again still opens its folder this time.
            if stale, (try? await open(folder)) != nil { return }
            problem = Self.problem(opening: folder, error)
        }
    }

    /// The folder the user picked in the Files app, opened and kept for the next launch. One that does
    /// not open leaves the folder that was open, and says why.
    func pick(_ folder: URL) async {
        do {
            try await open(folder, keep: true)
            problem = nil
        } catch {
            problem = Self.problem(opening: folder, error)
        }
    }

    static func problem(opening folder: URL, _ error: Error) -> String {
        "Margin could not open “\(folder.lastPathComponent)”. \(error.localizedDescription)"
    }

    func clearProblem() {
        problem = nil
    }

    /// Reads `folder`'s notes inside its security scope and, once they are read and its bookmark is
    /// kept when `keep` asks, puts it in place of the folder open (M37.F2).
    func open(_ folder: URL, keep: Bool = false) async throws {
        // A folder from the picker reads only inside its security scope. A folder the app owns needs none.
        let started = scope.start(folder)
        let store = makeStore(folder)
        let metas: [NoteMeta]
        do {
            // A folder that is gone lists as empty, so it is looked for first.
            guard try folder.checkResourceIsReachable(), (try folder.resourceValues(forKeys: [.isDirectoryKey])).isDirectory == true else {
                throw CocoaError(.fileReadNoSuchFile, userInfo: [NSURLErrorKey: folder])
            }
            metas = try await store.scan()
            if keep { try access.remember(folder) }
        } catch {
            if started { scope.stop(folder) }
            throw error
        }
        // The open note is saved while its folder's scope is still open, and no longer reaches the page.
        await editor?.close()
        editor = nil
        waitingFor = nil
        notice = nil
        if let presenter { NSFileCoordinator.removeFilePresenter(presenter) }
        presenter = nil
        if let scoped { scope.stop(scoped) }
        scoped = started ? folder : nil
        await index.build(root: folder, notes: metas)
        self.store = store
        all = metas.sorted { $0.modified != $1.modified ? $0.modified > $1.modified : $0.title.localizedStandardCompare($1.title) == .orderedAscending }
        query = ""
        shown = all
        folderName = folder.lastPathComponent
        self.folder = folder
        openings += 1
        let presenter = FolderPresenter(folder: folder) { [weak self] url in
            Task { @MainActor in await self?.changed(url) }
        }
        NSFileCoordinator.addFilePresenter(presenter)
        self.presenter = presenter
    }

    /// A file in the folder changed, here or on another device: the list and the index follow it, and
    /// the open note takes an outside edit.
    private func changed(_ url: URL) async {
        guard let store else { return }
        defer { revision += 1 }
        let changes = await store.changes(at: [url.path])
        for note in changes.updated {
            await index.update(note.meta, text: note.text)
            keep(note.meta)
        }
        changes.waiting.forEach(keep)
        for path in changes.gone {
            let id = NoteID(relativePath: path)
            await index.remove(id)
            all.removeAll { $0.id == id }
        }
        all.sort { $0.modified != $1.modified ? $0.modified > $1.modified : $0.title.localizedStandardCompare($1.title) == .orderedAscending }
        await search(query)
        if let editor, let open = editor.openNote, changes.updated.contains(where: { $0.meta.id == open }) {
            await editor.outsideChange()
        }
        // A note a screen waits on opens once iCloud has sent it (M37.F2).
        if let waiting = waitingFor, let editor, let arrived = changes.updated.first(where: { $0.meta.id == waiting }) {
            _ = try? await show(arrived.meta, in: editor)
        }
    }

    /// The screen waiting on `id` closed, so the note no longer opens when it arrives.
    func stopWaiting(for id: NoteID) {
        guard waitingFor == id else { return }
        waitingFor = nil
        notice = nil
    }

    private func keep(_ meta: NoteMeta) {
        all.removeAll { $0.id == meta.id }
        all.append(meta)
    }

    /// Opens a listed note in the editor page, and says whether it opened.
    @discardableResult
    func show(_ note: NoteMeta, in editor: PhoneEditor) async throws -> Bool {
        guard let store else { return false }
        self.editor = editor
        do {
            try await editor.open(note.id, in: store)
        } catch is NotDownloaded {
            // The store asked iCloud for it, and the folder presenter hears it arrive.
            notice = "\(note.title) is downloading from iCloud. It opens when it arrives."
            waitingFor = note.id
            return false
        }
        notice = nil
        waitingFor = nil
        return true
    }

    /// What an AI command may send, as the Mac's `aiPreparation` decides: the open note after its
    /// unsaved text is written, refused when the folder's AI rules keep it out (M37.8).
    func aiPreparation(for chosen: NoteID?) async -> AIPreparation {
        guard let folder, let store, let id = chosen ?? editor?.openNote else { return .refused("Open a note first.") }
        _ = await editor?.flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        guard let note = try? await store.peek(id) else { return .refused("Margin could not read this note.") }
        if let reason = workspace.refusal(note: id, text: note.text) { return .refused(reason) }
        return .ready(workspace.instructions.map { [AIContextNote(title: "Project instructions", text: $0)] } ?? [])
    }

    #if DEBUG
    /// The note a Debug build opens at launch with `-MarginPhoneOpenNote <path>`, for `make phone-shot NOTE=`.
    var launchNote: NoteMeta? {
        UserDefaults.standard.string(forKey: "MarginPhoneOpenNote").flatMap { path in all.first { $0.id.relativePath == path } }
    }
    #endif

    /// Filters the list through the index, or shows every note for an empty search.
    func search(_ text: String) async {
        query = text
        guard !text.trimmingCharacters(in: .whitespaces).isEmpty else {
            shown = all
            return
        }
        shown = await index.searchReporting(text).notes
    }
}
