import Foundation
import UIKit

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
    /// How many outside edits of the open note reached the page.
    private(set) var outsideChanges = 0
    /// Counts openings, so a save from an earlier opening of the same note is dropped.
    private var epoch = 0

    let settings: AppSettings

    /// Gives the phone its own starting values before the first read: 17-point type, as iOS sets its body text.
    static func prepare(_ defaults: UserDefaults) {
        defaults.register(defaults: ["fontSize": 17.0])
    }

    /// The settings the page gets: the user's, kept in the Mac's own `AppSettings`, and that the phone
    /// runs no code block or SQL block (D55).
    var pageSettings: EditorSettings {
        var page = settings.editor
        page.runsCode = false
        return page
    }

    /// Keeps a setting the user changed and sends the page the new settings.
    func apply(_ setting: AppSettings.EditorSetting) async throws {
        settings.apply(setting)
        if configured { try await host.send(.setSettings(SetSettings(settings: pageSettings))) }
    }

    init(webRoot: URL, settings: AppSettings = AppSettings(defaults: UserDefaults.standard), watch: PageWatchdog.Timing = .standard) {
        self.settings = settings
        host = EditorHost(webRoot: webRoot, watch: watch)
        host.onSave = { [weak self] save in
            await self?.save(save) ?? SaveResult(outcome: .failed, reason: "Margin closed the note first.")
        }
        // M38.F3: a block that stopped the page holds the note's blocks, and the new page opens it again.
        host.onHung = { [weak self] in
            if let note = self?.openNote { self?.heldNotes.insert(note) }
        }
        host.onReloaded = { [weak self] in
            Task { await self?.reopen() }
        }
    }

    /// Notes whose HTML blocks draw without their scripts until the app opens again (M38.F3).
    private(set) var heldNotes: Set<NoteID> = []

    /// The page loaded again with nothing in it, so it gets its settings and the open note once more.
    private func reopen() async {
        configured = false
        guard let store, let id = openNote else { return }
        try? await open(id, in: store)
    }

    private var configured = false
    /// What the page is told of AI before its first note. Off until `PhoneAI` says otherwise (M37.8).
    var aiState: () -> SetAI = { SetAI(enabled: false) }

    func open(_ id: NoteID, in store: NoteStore) async throws {
        if !configured {
            try await host.send(.setSettings(SetSettings(settings: pageSettings)))
            try await host.send(.setAI(aiState()))
            configured = true
        }
        let note = try await store.read(id)
        // As the Mac's `open` does: the note being left is saved first, and one that cannot be stays open.
        let previous = openNote
        if previous != nil, await flush() == .failed { throw StillOpen() }
        epoch += 1
        self.store = store
        openNote = id
        let left = try await host.send(.openDocument(OpenDocument(id: id, epoch: epoch, text: note.text, profile: settings.defaultProfile, readOnly: note.readOnlyReason, holdScripts: heldNotes.contains(id) ? true : nil)))
        // Text typed after the flush was still the note before's when the page took this one.
        if let previous, previous != id, let left, !(left is NSNull), let data = try? JSONSerialization.data(withJSONObject: left),
           let typed = try? JSONDecoder().decode(FlushResult.self, from: data), typed.id == previous {
            _ = try? await store.write(typed.id, text: typed.text, version: typed.version)
        }
    }

    /// The open note's last changes could not be written, so it stays open.
    struct StillOpen: LocalizedError {
        var errorDescription: String? { "Margin could not save the open note, so it stays open." }
    }

    func run(_ action: Action) async throws {
        try await host.send(.runCommand(RunCommand(name: action.command)))
    }

    /// Opens the page's list of AI commands, which the phone reaches by the bar and not by a key (M37.8).
    func openAI() async throws {
        try await host.send(.runCommand(RunCommand(name: "ai.menu")))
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

    /// Another device changed the open note. As the Mac does, the page takes the outside text when it
    /// holds nothing unsaved, and the store adopts it. Otherwise the outside text goes to a conflict copy
    /// and the page's text is saved. The phone's own save reads as no change.
    func outsideChange() async {
        guard let store, let id = openNote else { return }
        let opening = epoch
        guard let external = try? await store.readOutsideEdit(id), openNote == id, epoch == opening else { return }
        guard let reply = try? await host.send(.applyExternalText(ApplyExternalText(id: id, text: external.text))),
              let data = try? JSONSerialization.data(withJSONObject: reply),
              let result = try? JSONDecoder().decode(ApplyResult.self, from: data), openNote == id, epoch == opening else { return }
        if result.applied {
            await store.adopt(external, for: id)
            outsideChanges += 1
        } else if result.reason == .unsaved {
            _ = try? await store.keep(external, of: id, at: Date())
            _ = await flush()
        }
    }

    /// How the phone asks iOS for time to finish a save as the app leaves, and says it is done.
    struct Background {
        var begin: @MainActor () -> Int
        var end: @MainActor (Int) -> Void
    }

    var background = Background(begin: { SystemBackground.shared.begin() }, end: { SystemBackground.shared.end($0) })

    /// Another folder opened: the open note's last changes are written, and the page's text is no
    /// longer a note this editor saves (M37.F2).
    func close() async {
        _ = await flush()
        openNote = nil
        store = nil
        epoch += 1
    }

    /// The app left the screen: the page's unsaved text is written inside a background task, since
    /// iOS suspends an app soon after it leaves and would stop the save halfway.
    func leaveApp() async {
        let task = background.begin()
        _ = await flush()
        background.end(task)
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

/// UIKit's background tasks, each ended once, by the save or by iOS running out of time.
@MainActor
final class SystemBackground {
    static let shared = SystemBackground()
    private var running: [Int: UIBackgroundTaskIdentifier] = [:]
    private var next = 0

    func begin() -> Int {
        next += 1
        let key = next
        running[key] = UIApplication.shared.beginBackgroundTask(withName: "Save the open note") { [weak self] in
            MainActor.assumeIsolated { self?.end(key) }
        }
        return key
    }

    func end(_ key: Int) {
        guard let task = running.removeValue(forKey: key) else { return }
        UIApplication.shared.endBackgroundTask(task)
    }
}
