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
    private(set) var shown: [NoteMeta] = []
    private(set) var folderName: String?

    init(access: FolderAccess) {
        self.access = access
    }

    /// Opens the folder kept from an earlier launch, if any. A Debug build launched with
    /// `-MarginPhoneNotesRoot <path>` opens that folder instead, for `make phone-shot`.
    func start() async {
        #if DEBUG
        if let path = UserDefaults.standard.string(forKey: "MarginPhoneNotesRoot") {
            try? await open(URL(fileURLWithPath: path, isDirectory: true))
            return
        }
        #endif
        guard let folder = access.resolve() else { return }
        try? await open(folder)
    }

    /// The folder the user picked in the Files app, kept for the next launch and opened.
    func pick(_ folder: URL) async throws {
        try access.remember(folder)
        try await open(folder)
    }

    func open(_ folder: URL) async throws {
        scoped?.stopAccessingSecurityScopedResource()
        // A folder from the picker reads only inside its security scope. A folder the app owns needs none.
        scoped = folder.startAccessingSecurityScopedResource() ? folder : nil
        let store = NoteStore(root: folder)
        let metas = try await store.scan()
        await index.build(root: folder, notes: metas)
        self.store = store
        all = metas.sorted { $0.modified != $1.modified ? $0.modified > $1.modified : $0.title.localizedStandardCompare($1.title) == .orderedAscending }
        shown = all
        folderName = folder.lastPathComponent
    }

    /// Opens a listed note in the editor page.
    func show(_ note: NoteMeta, in editor: PhoneEditor) async throws {
        guard let store else { return }
        try await editor.open(note.id, in: store)
    }

    #if DEBUG
    /// The note a Debug build opens at launch with `-MarginPhoneOpenNote <path>`, for `make phone-shot NOTE=`.
    var launchNote: NoteMeta? {
        UserDefaults.standard.string(forKey: "MarginPhoneOpenNote").flatMap { path in all.first { $0.id.relativePath == path } }
    }
    #endif

    /// Filters the list through the index, or shows every note for an empty search.
    func search(_ text: String) async {
        guard !text.trimmingCharacters(in: .whitespaces).isEmpty else {
            shown = all
            return
        }
        shown = await index.searchReporting(text).notes
    }
}
