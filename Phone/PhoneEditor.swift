import Foundation

/// The open note on the phone, in the bundled page through the Mac's own `EditorHost` (M37.4, D53).
/// A save goes to the Mac's `NoteStore`, whose version check drops one the page sent before.
@MainActor
final class PhoneEditor {
    /// The buttons of the bar above the keyboard, each one of the page's commands.
    enum Action: CaseIterable {
        case heading, list, task, link

        var command: String {
            switch self {
            case .heading: "editor.heading2"
            case .list: "editor.bulletList"
            case .task: "editor.taskItem"
            case .link: "editor.link"
            }
        }
    }

    let host: EditorHost
    private var store: NoteStore?
    private(set) var openNote: NoteID?
    /// Counts openings, so a save from an earlier opening of the same note is dropped.
    private var epoch = 0

    init(webRoot: URL) {
        host = EditorHost(webRoot: webRoot)
        host.onSave = { [weak self] save in
            await self?.save(save) ?? SaveResult(outcome: .failed, reason: "Margin closed the note first.")
        }
    }

    /// What the phone's page is told before its first note: the default flavor and type, and that the
    /// phone runs no code block or SQL block (D55).
    static let settings = EditorSettings(profile: .all, fontFamily: .system, fontSize: 17, maxLineWidth: nil, lineNumbers: false, spellCheck: true, remoteImages: false, hideSyntax: false, runsCode: false)
    private var configured = false

    func open(_ id: NoteID, in store: NoteStore) async throws {
        if !configured {
            try await host.send(.setSettings(SetSettings(settings: Self.settings)))
            configured = true
        }
        let note = try await store.read(id)
        epoch += 1
        self.store = store
        openNote = id
        try await host.send(.openDocument(OpenDocument(id: id, epoch: epoch, text: note.text, profile: .all, readOnly: note.readOnlyReason)))
    }

    func run(_ action: Action) async throws {
        try await host.send(.runCommand(RunCommand(name: action.command)))
    }

    func save(_ save: Save) async -> SaveResult {
        guard let store, save.id == openNote, save.epoch == epoch else { return SaveResult(outcome: .stale) }
        do {
            switch try await store.write(save.id, text: save.text, version: save.version) {
            case .written: return SaveResult(outcome: .written)
            case .unchanged: return SaveResult(outcome: .unchanged)
            case .stale: return SaveResult(outcome: .stale)
            case .readOnly: return SaveResult(outcome: .readOnly)
            }
        } catch {
            return SaveResult(outcome: .failed, reason: error.localizedDescription)
        }
    }

    /// Asks the page for text it has not saved yet and writes it, as leaving a note or the app does.
    /// Nil when the page held nothing unsaved.
    func flush() async -> SaveResult.Outcome? {
        guard let reply = try? await host.send(.flush), !(reply is NSNull),
              let data = try? JSONSerialization.data(withJSONObject: reply),
              let held = try? JSONDecoder().decode(FlushResult.self, from: data) else { return nil }
        let saved = await save(Save(id: held.id, epoch: held.epoch, version: held.version, text: held.text, authorship: held.authorship))
        _ = try? await host.send(.saveReport(SaveReport(epoch: held.epoch, version: held.version, outcome: saved.outcome, reason: saved.reason)))
        return saved.outcome
    }
}
