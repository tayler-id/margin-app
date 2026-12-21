import AppIntents
import CoreSpotlight
import Foundation
import UniformTypeIdentifiers

// M41.13 (D39): Margin's App Intents for Shortcuts and Spotlight, and notes in Spotlight as entities.
// Each intent is a thin call into the running AppModel, so it writes through the same store and
// follows the same AI rules as the panel does. Siri cannot speak App Shortcuts on macOS, so the
// phrases only name the shortcuts in the Shortcuts app and Spotlight.

/// The running app's notes, which AppDelegate sets at launch and tests point at a temp folder.
@MainActor
enum IntentNotes {
    static var model: AppModel?
    /// Brings the panel forward, for Open Note.
    static var showPanel: () -> Void = {}

    static func current() throws -> AppModel {
        guard let model else { throw IntentProblem("Margin has no notes folder yet. Open Margin and choose one.") }
        return model
    }
}

/// Why an intent could not finish, in the words Shortcuts shows.
struct IntentProblem: LocalizedError, CustomLocalizedStringResourceConvertible {
    let reason: String
    init(_ reason: String) { self.reason = reason }
    var errorDescription: String? { reason }
    var localizedStringResource: LocalizedStringResource { "\(reason)" }
}

/// A note, by its path in the notes folder and its title.
struct NoteEntity: IndexedEntity, Equatable {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Note")
    static let defaultQuery = NoteQuery()

    var id: String
    var title: String

    init(id: String, title: String) {
        self.id = id
        self.title = title
    }

    init(_ meta: NoteMeta) {
        self.init(id: meta.id.relativePath, title: meta.title)
    }

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(title)", subtitle: "\(id)")
    }

    /// Spotlight holds the title and the path, not the text.
    var attributeSet: CSSearchableItemAttributeSet {
        let set = CSSearchableItemAttributeSet(contentType: UTType(filenameExtension: "md") ?? .plainText)
        set.title = title
        set.displayName = title
        set.contentDescription = id
        return set
    }
}

struct NoteQuery: EntityStringQuery {
    @MainActor
    func entities(for identifiers: [String]) async throws -> [NoteEntity] {
        try IntentNotes.current().notes(with: identifiers.map { NoteID(relativePath: $0) }).map(NoteEntity.init)
    }

    @MainActor
    func entities(matching string: String) async throws -> [NoteEntity] {
        try await IntentNotes.current().findNotes(string).map(NoteEntity.init)
    }

    @MainActor
    func suggestedEntities() async throws -> [NoteEntity] {
        try IntentNotes.current().recentNotes().map(NoteEntity.init)
    }
}

struct NewNoteIntent: AppIntent {
    static let title: LocalizedStringResource = "New Note"
    static let description = IntentDescription("Makes a note at the top of the notes folder, named from the title and holding the text.")

    @Parameter(title: "Title")
    var title: String

    @Parameter(title: "Text")
    var text: String?

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<NoteEntity> {
        let meta = try await IntentNotes.current().newNote(title: title, text: text ?? "")
        return .result(value: NoteEntity(meta))
    }
}

struct AppendToNoteIntent: AppIntent {
    static let title: LocalizedStringResource = "Append to Note"
    static let description = IntentDescription("Adds the text on a new line at the end of the note.")

    @Parameter(title: "Note")
    var note: NoteEntity

    @Parameter(title: "Text")
    var text: String

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<NoteEntity> {
        try await IntentNotes.current().append(text, to: NoteID(relativePath: note.id))
        return .result(value: note)
    }
}

struct FindNotesIntent: AppIntent {
    static let title: LocalizedStringResource = "Find Notes"
    static let description = IntentDescription("Finds the notes that hold the words, as the search field does.")

    @Parameter(title: "Words")
    var words: String

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<[NoteEntity]> {
        .result(value: try await IntentNotes.current().findNotes(words).map(NoteEntity.init))
    }
}

/// An OpenIntent, so a note chosen in Spotlight opens through it too.
struct OpenNoteIntent: OpenIntent {
    static let title: LocalizedStringResource = "Open Note"
    static let description = IntentDescription("Opens the note in Margin's panel.")
    static let openAppWhenRun = true

    @Parameter(title: "Note")
    var target: NoteEntity

    @MainActor
    func perform() async throws -> some IntentResult {
        try await IntentNotes.current().openFromShortcut(NoteID(relativePath: target.id))
        IntentNotes.showPanel()
        return .result()
    }
}

struct AskAboutNotesIntent: AppIntent {
    static let title: LocalizedStringResource = "Ask About Notes"
    static let description = IntentDescription("Answers a question from your notes, with AI as Settings chooses, citing each note it uses. With Claude or another provider chosen, the passages it finds leave your Mac with no bar to review them first.")

    @Parameter(title: "Question")
    var question: String

    @MainActor
    func perform() async throws -> some IntentResult & ReturnsValue<String> {
        .result(value: try await IntentNotes.current().askAboutNotes(question))
    }
}

struct MarginShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: NewNoteIntent(), phrases: ["New note in \(.applicationName)"], shortTitle: "New Note", systemImageName: "square.and.pencil")
        AppShortcut(intent: AppendToNoteIntent(), phrases: ["Append to a note in \(.applicationName)"], shortTitle: "Append to Note", systemImageName: "text.append")
        AppShortcut(intent: FindNotesIntent(), phrases: ["Find notes in \(.applicationName)"], shortTitle: "Find Notes", systemImageName: "magnifyingglass")
        AppShortcut(intent: OpenNoteIntent(), phrases: ["Open a note in \(.applicationName)"], shortTitle: "Open Note", systemImageName: "doc.text")
        AppShortcut(intent: AskAboutNotesIntent(), phrases: ["Ask \(.applicationName) about my notes"], shortTitle: "Ask About Notes", systemImageName: "questionmark.bubble")
    }
}

/// What Spotlight holds of the notes folder: each note's title and path, kept in step as notes come and go.
enum SpotlightNotes {
    static func update(added: [NoteMeta], removed: [NoteID], replacing: Bool = false) async {
        do {
            if replacing { try await CSSearchableIndex.default().deleteAppEntities(ofType: NoteEntity.self) }
            if !added.isEmpty { try await CSSearchableIndex.default().indexAppEntities(added.map(NoteEntity.init)) }
            if !removed.isEmpty { try await CSSearchableIndex.default().deleteAppEntities(identifiedBy: removed.map(\.relativePath), ofType: NoteEntity.self) }
        } catch {
            NSLog("Margin could not update Spotlight: %@", String(describing: error))
        }
    }
}
