import Foundation

// Mirrors web/src/bridge/protocol.ts. bridge/fixtures/ holds one JSON file per message, and
// AppTests/BridgeFixtureTests.swift and web/src/bridge/protocol.test.ts both decode them.

enum Profile: String, Codable, Sendable { case commonmark, github, obsidian, pandoc, multimarkdown, all }

enum FontFamily: String, Codable, Sendable { case system, monospaced, serif }

/// Settings' Theme (M24.37): Margin's own colors, or Sepia's warm paper.
enum Theme: String, Codable, CaseIterable, Sendable {
    case standard, sepia

    var title: String {
        switch self {
        case .standard: "Standard"
        case .sepia: "Sepia"
        }
    }
}

/// Settings' Text direction (M24.351): each line by its first letter, or every line one way.
enum TextDirection: String, Codable, CaseIterable, Sendable {
    case auto, ltr, rtl

    var title: String {
        switch self {
        case .auto: "Automatic"
        case .ltr: "Left to right"
        case .rtl: "Right to left"
        }
    }
}

/// The dialect for notes whose front matter names none (SPEC "Schema blocks").
enum SQLDialect: String, Codable, CaseIterable, Sendable {
    case postgresql13 = "postgresql 13", postgresql14 = "postgresql 14", postgresql15 = "postgresql 15", postgresql16 = "postgresql 16", postgresql17 = "postgresql 17"
    case sqlite

    var title: String { self == .sqlite ? "SQLite" : rawValue.replacingOccurrences(of: "postgresql", with: "PostgreSQL") }
}

struct TextSelection: Codable, Equatable, Sendable {
    var anchor: Int
    var head: Int
}

struct EditorSettings: Codable, Equatable, Sendable {
    /// The flavor for notes whose front matter names none.
    var profile: Profile
    var fontFamily: FontFamily
    var fontSize: Double
    /// Characters per line; nil means no limit.
    var maxLineWidth: Int?
    var lineNumbers: Bool
    var spellCheck: Bool
    var remoteImages: Bool
    /// Hides Markdown marks away from the caret.
    var hideSyntax: Bool
    /// Edit Without Marks: with hidden syntax on, the caret's line hides its marks too (M33.1).
    var editWithoutMarks = false
    /// Focus Mode: the editor dims every block but the caret's and hides its footer (M17.1).
    var focusMode = false
    /// Typewriter scrolling: the caret's line stays at the middle of the editor (M17.2).
    var typewriter = false
    /// The body's line height as a multiple of its size, and the extra space under each paragraph in
    /// body text sizes (M17.3).
    var lineHeight = 1.6
    var paragraphSpacing = 0.0
    var sqlDialect = SQLDialect.postgresql17
    /// The Mac's region, which answers in calc scopes are read and written in (M14.14).
    var region = CalcRegion()
    /// Whether a large answer shows in notation, as 1.5M, and how many decimal places every answer
    /// shows, nil for automatic (M14.22).
    var calcNotation = true
    var calcPlaces: Int?
    /// The direction of notes whose front matter names none (M24.351).
    var textDirection = TextDirection.auto
    /// False on the phone, which runs no code block or SQL block (M37.4, D55). Nil, which the Mac
    /// sends by leaving it out, means it does.
    var runsCode: Bool?
    /// The colors of the editor, the preview and the slides (M24.37).
    var theme = Theme.standard
}

/// The Mac's region as a BCP 47 tag, its number marks, which System Settings may set apart from
/// the region, and its time zone.
struct CalcRegion: Codable, Equatable, Sendable {
    var locale = "en-US"
    var timeZone = "UTC"
    var decimal = "."
    var group = ","

    static func of(_ locale: Locale, zone: TimeZone) -> CalcRegion {
        CalcRegion(locale: locale.identifier(.bcp47), timeZone: zone.identifier, decimal: locale.decimalSeparator ?? ".", group: locale.groupingSeparator ?? ",")
    }

    static var current: CalcRegion { of(.autoupdatingCurrent, zone: .autoupdatingCurrent) }
}

/// Who wrote a passage (D26).
struct AuthorshipSource: Codable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable { case ai, you, unknown }
    var kind: Kind
    var provider: String?
    var model: String?
    var at: String?
}

/// A passage with its text, so it can find its place again after an edit outside Margin.
struct AuthorshipSpan: Codable, Equatable, Sendable {
    var from: Int
    var to: Int
    var quote: String
    var source: AuthorshipSource
}

struct ShowAuthorship: Codable, Equatable, Sendable { var shown: Bool }

struct OpenDocument: Codable, Equatable, Sendable {
    var id: NoteID
    /// Counts openings, so native can drop a save from an earlier opening of the same note.
    var epoch: Int
    var text: String
    var profile: Profile
    var selection: TextSelection?
    var scrollTop: Double?
    var highlightTerms: [String]?
    /// Why the note is read-only, shown as a banner. Nil when it can be edited.
    var readOnly: String?
    var authorship: [AuthorshipSpan]?
    /// The note's HTML blocks draw without their scripts, since one stopped the page answering (M38.F1).
    var holdScripts: Bool?
}

struct ApplyExternalText: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
}

/// A short message the page shows for a few seconds.
struct Notice: Codable, Equatable, Sendable { var text: String }
/// The open note's file is gone. The page keeps the text and says so until the next save writes it.
struct MarkDeleted: Codable, Equatable, Sendable { var id: NoteID }
/// The open note's file is back with the bytes Margin last read or wrote, so "Deleted on disk" goes.
struct MarkRestored: Codable, Equatable, Sendable { var id: NoteID }
struct CloseDocument: Codable, Equatable, Sendable { var id: NoteID }
/// The open note was renamed outside Margin, so its saves go to the new path.
struct NoteMoved: Codable, Equatable, Sendable {
    var from: NoteID
    var to: NoteID
}

struct SetMode: Codable, Equatable, Sendable { var mode: EditorMode }
struct SetSettings: Codable, Equatable, Sendable { var settings: EditorSettings }
enum KeyMod: String, Codable, Sendable { case cmd, shift, alt, ctrl, fn }

struct KeyChord: Codable, Hashable, Sendable {
    var key: String
    var mods: [KeyMod]
}

enum CommandPlace: String, Codable, Sendable { case panel, search, editor }

/// A menu item or a search field key, as the page's command table holds it. Native runs it.
struct NativeCommand: Codable, Equatable, Sendable {
    var id: String
    var title: String
    var place: CommandPlace
    /// The ⌘/ sheet's group.
    var group: String
    var defaultKeys: [KeyChord]
    /// True for a key that acts on where the caret is: it shows on the sheet only and keeps its key.
    var fixed: Bool?
}

struct Commands: Codable, Equatable, Sendable { var list: [NativeCommand] }

/// The selection popover's buttons by command id, in their order (M24.601).
struct FormatBarIDs: Codable, Equatable, Sendable { var ids: [String] }

/// A plugin that is on, as the page needs it to make its frame and list what it adds (M32.31).
struct PluginSpec: Codable, Equatable, Sendable {
    var name: String
    var commands: [PluginManifest.Item]
    var slash: [PluginManifest.Item]
    var blocks: [String]
}

struct PluginsMessage: Codable, Equatable, Sendable { var plugins: [PluginSpec] }

/// The commands Record Macro kept, which native names and writes into `.margin/macros/` (M32.6).
struct SaveMacro: Codable, Equatable, Sendable { var commands: [String] }
/// The name the macro was kept under, why it was not, or neither when the user cancelled.
struct MacroSaved: Codable, Equatable, Sendable {
    var name: String?
    var problem: String?
}
struct MacroRow: Codable, Equatable, Sendable {
    var name: String
    var commands: [String]
}
struct Macros: Codable, Equatable, Sendable { var list: [MacroRow] }

/// A file in `.margin/commands/`. `problem` says why it cannot run.
struct SavedCommandRow: Codable, Equatable, Sendable {
    var id: String
    var title: String
    var problem: String?
}

struct SavedCommands: Codable, Equatable, Sendable {
    var list: [SavedCommandRow]
    /// Each command that names a model the chosen provider offers, with its dated rates (M41.19).
    var models: [CommandModel]?
}

/// A command's own model and what it costs, for the page's estimate.
struct CommandModel: Codable, Equatable, Sendable {
    var command: String
    var model: String
    var rates: AIRates
}

/// A file in `.margin/templates/`: its name without `.md`, and its text in the snippet syntax.
struct TemplateRow: Codable, Equatable, Sendable {
    var name: String
    var text: String
}

struct Templates: Codable, Equatable, Sendable { var list: [TemplateRow] }

/// The CSS of the folder theme Settings names (M24.371), empty for none.
struct OwnTheme: Codable, Equatable, Sendable {
    var css: String
}

/// `.margin/snippets.json` as native found it: its text, or why it could not be read. Neither means
/// the folder has no such file. The page reads the text, since it holds the snippet parser.
/// `.margin/schema.json` travels the same way, as `schemaConfig` (M21.3).
struct SnippetsFile: Codable, Equatable, Sendable {
    var text: String?
    var problem: String?
}

/// The user's keybindings.json. A nil value unbinds that command.
struct Bindings: Codable, Equatable, Sendable { var bindings: [String: [KeyChord]?] }

/// A command as the Shortcuts pane lists it, with the keys it really has.
struct ResolvedCommand: Codable, Equatable, Sendable {
    var id: String
    var title: String
    var place: CommandPlace
    var group: String
    var keys: [KeyChord]
    var defaultKeys: [KeyChord]
    var fixed: Bool?
}

struct KeyConflict: Codable, Equatable, Sendable {
    var chord: KeyChord
    var ids: [String]
}

struct TextSystemLoss: Codable, Equatable, Sendable {
    var chord: KeyChord
    var id: String
}

/// The page's answer to bindings, after the rules in SPEC "Commands".
struct ResolvedKeys: Codable, Equatable, Sendable {
    var commands: [ResolvedCommand]
    var conflicts: [KeyConflict]
    var textSystem: [TextSystemLoss]
}

enum AIScopeKind: String, Codable, Sendable { case selection, section, note, image, chat }

/// The page asks for a run. `detail` is what a command asked the user, such as the language.
struct AIRun: Codable, Equatable, Sendable {
    var run: Int
    var command: String
    var scope: AIScopeKind
    var text: String
    var detail: String?
    /// The note this text came from, when it is not the open one.
    var note: NoteID?
    /// The front matter key Fill Property with AI writes (M41.12).
    var property: String?
}

/// A note whose `depends:` needs a look.
struct DependsRow: Codable, Equatable, Sendable {
    enum State: String, Codable, Sendable { case changed, missing }
    var id: NoteID
    var target: String
    var dependency: NoteID?
    var state: State
}

/// The reply to aiDependsRead.
struct DependsRows: Codable, Equatable, Sendable { var rows: [DependsRow] }

struct AIDependsRead: Codable, Equatable, Sendable {}

/// A change an agent asks for, which waits for the user. A new note has an empty `base` and `digest`.
struct AgentProposal: Codable, Equatable, Sendable {
    var id: Int
    var client: String
    var why: String
    var path: NoteID
    var base: String
    var digest: String
    var text: String
}

struct AgentProposals: Codable, Equatable, Sendable { var list: [AgentProposal] }
struct AgentDone: Codable, Equatable, Sendable { var ids: [Int] }

struct AskRead: Codable, Equatable, Sendable { var question: String }

/// A part of a note a question points at.
struct AskPassage: Codable, Equatable, Sendable {
    var id: NoteID
    var heading: String?
    var text: String
}

struct QueryTargetRead: Codable, Equatable, Sendable { var connection: String }
struct ImportSchema: Codable, Equatable, Sendable { var connection: String }
struct OpenNote: Codable, Equatable, Sendable { var id: String }

/// New Note from Template: the page names the template the user chose, and native asks for the title.
struct NewNoteFromTemplate: Codable, Equatable, Sendable { var template: String }

/// New Tab's note (M41.F6): native makes a blank note, as ⌘N then Return does, and opens it in the tab the page just added.
struct NewBlankNote: Codable, Equatable, Sendable {}
struct ReadBaseFilter: Codable, Equatable, Sendable { var text: String }
/// Asks the page to draw a note's text as one HTML document, as Export… draws the open note (M24.281).
struct RenderNote: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
}
/// Tagged PDF (M24.592): a note to return as a block list, its styles computed with the template's CSS.
struct TaggedDocumentRequest: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
    var css: String
}
/// The definitions note's text, whose variables, units and rates apply in every calc scope, or empty for none (M14.13).
struct CalcDefinitions: Codable, Equatable, Sendable { var text: String }
/// The page's reading of a base for a saved search: the filter its first view uses, none when it
/// shows every note, or why the base does not parse.
struct BaseFilterReply: Codable, Equatable, Sendable {
    var filter: BaseFilter?
    var problem: String?
}
/// A base cell's edit to a note the editor does not have open (M28.6). The page reads the note,
/// sets the key, and writes the text back over the bytes it read.
struct ReadNote: Codable, Equatable, Sendable { var id: NoteID }
struct WriteNote: Codable, Equatable, Sendable {
    var id: NoteID
    var digest: String
    var text: String
}
struct UndoNoteWrite: Codable, Equatable, Sendable {
    var edit: Int
    var redo: Bool
}
/// The reply to peekNote (M24.171): a note's text to show, read-only notes too, or why there is none.
struct NotePeek: Codable, Equatable, Sendable {
    var text: String?
    var problem: String?
}

/// Asks for the note a link names, for its hover preview (M24.23). `target` is a wikilink's
/// target with any #heading when `wikilink` holds, and otherwise a Markdown link's address.
struct PeekLink: Codable, Equatable, Sendable {
    var wikilink: Bool
    var target: String
}

/// One backup (M24.271): its folder's name, when Margin made it in ISO 8601 UTC, and how many files it holds.
struct BackupItem: Codable, Equatable, Sendable {
    var name: String
    var at: String
    var files: Int
}

/// The reply to listBackups, newest first.
struct BackupList: Codable, Equatable, Sendable {
    var backups: [BackupItem]
}

/// What a backed-up note is now, against the notes folder.
enum BackupNoteState: String, Codable, Sendable { case same, changed, gone }

/// A note a backup holds, by its path in the notes folder.
struct BackupNote: Codable, Equatable, Sendable {
    var path: String
    var state: BackupNoteState
}

/// The reply to listBackupNotes: the backup's notes by path, or why there are none.
struct BackupNotes: Codable, Equatable, Sendable {
    var notes: [BackupNote]?
    var problem: String?
}

/// The reply to restoreFromBackup: what Margin did, in words for a notice.
struct BackupRestored: Codable, Equatable, Sendable {
    var said: String
    /// Whether native refused or could not write, so the file is not at its path (M24.51).
    var failed: Bool
}

/// One snapshot of a note (M24.26): its file's name, and when Margin took it in ISO 8601 UTC.
struct SnapshotItem: Codable, Equatable, Sendable {
    var name: String
    var at: String
}

/// The reply to listSnapshots, newest first.
struct SnapshotList: Codable, Equatable, Sendable {
    var snapshots: [SnapshotItem]
}

/// One .editorconfig (M24.52): its text, and the note's folder as a path from the file's own folder.
struct FoundEditorConfig: Codable, Equatable, Sendable {
    var text: String
    var folder: String
}

/// The nearest Prettier config (M24.521): its file name, its text unless it is a script Margin does
/// not run, the note's folder as a path from the config's folder, and why Margin could not read it.
struct FoundPrettierConfig: Codable, Equatable, Sendable {
    var name: String
    var text: String
    var folder: String
    var problem: String?
}

/// The reply to readEditorConfigs, nearest first, with the nearest Prettier config.
struct EditorConfigs: Codable, Equatable, Sendable {
    var files: [FoundEditorConfig]
    var prettier: FoundPrettierConfig?
}

/// The nearest .vale.ini (M24.531): its text, and the note's path from its folder.
struct ValeIniFile: Codable, Equatable, Sendable {
    var text: String
    var path: String
}

/// A rule or vocabulary file under the StylesPath, by its path there.
struct ValeFile: Codable, Equatable, Sendable {
    var path: String
    var text: String
}

/// An agent instruction file (M24.57): its path from the notes folder and its text.
struct AgentFile: Codable, Equatable, Sendable {
    var path: String
    var text: String
}

/// The reply to readAgentFiles, by path, and the files too big to read.
struct AgentFileList: Codable, Equatable, Sendable {
    var files: [AgentFile]
    var tooBig: [String]
}

/// One saved layout as Layouts… lists it: its name, how many tabs it opens and its mode.
struct LayoutEntry: Codable, Equatable, Sendable {
    var name: String
    var tabs: Int
    var mode: EditorMode
}

/// One workspace as Switch Workspace… lists it: its path, name, path with the home folder as ~, and state.
struct WorkspaceEntry: Codable, Equatable, Sendable {
    var path: String
    var name: String
    var place: String
    var missing: Bool
    var current: Bool
}

/// The reply to listWorkspaces, newest first.
struct WorkspaceList: Codable, Equatable, Sendable {
    var workspaces: [WorkspaceEntry]
}

/// The reply to switchWorkspace: why the switch did not happen, or nothing when it did.
struct WorkspaceSwitched: Codable, Equatable, Sendable {
    var problem: String?
}

/// The reply to listLayouts, by name.
struct LayoutList: Codable, Equatable, Sendable {
    var layouts: [LayoutEntry]
}

/// The reply to saveLayout: whether a layout of that name was there before.
struct LayoutSaved: Codable, Equatable, Sendable {
    var replaced: Bool
}

/// The reply to loadLayout: the tabs and reference note whose notes are still there, or why there are none.
struct PageLayout: Codable, Equatable, Sendable {
    var tabs: [String]?
    var current: Int?
    var reference: String?
    var problem: String?
}

/// The reply to readValeFiles: the ini and its files, that there is no ini, or why it was not read.
struct ValeFiles: Codable, Equatable, Sendable {
    var ini: ValeIniFile?
    var files: [ValeFile]?
    var missing: Bool?
    var problem: String?
}

/// The reply to readProjectFile: the file's text, that there is no such file, or why it was not read.
struct ProjectFile: Codable, Equatable, Sendable {
    var text: String?
    var missing: Bool?
    var problem: String?
}

/// One open task in a note (M24.24): its line from 1, its words after the box, and the heading it
/// sits under.
struct TaskItem: Codable, Equatable, Sendable {
    var line: Int
    var text: String
    var heading: String?
}

/// A note's open tasks, in line order.
struct TaskNote: Codable, Equatable, Sendable {
    var id: NoteID
    var title: String
    var folder: String
    var tasks: [TaskItem]
}

/// The reply to listTasks: each note that holds an open task, newest first, and how many older
/// notes that hold one native did not read once it had enough.
struct TaskList: Codable, Equatable, Sendable {
    var notes: [TaskNote]
    var more: Int
}

/// The reply to peekLink: the note, its title and text, and the heading the link names, or why
/// there is no note to show.
struct LinkPeek: Codable, Equatable, Sendable {
    var id: NoteID?
    var title: String?
    var text: String?
    var heading: String?
    var problem: String?
}
/// The reply to readNote: the note's text and the digest of its bytes, or why the page cannot edit it.
struct NoteRead: Codable, Equatable, Sendable {
    var text: String?
    var digest: String?
    var problem: String?
}
/// The reply to writeNote and undoNoteWrite: the edit's number, which Undo and Redo name, or why nothing changed.
struct NoteWritten: Codable, Equatable, Sendable {
    var edit: Int?
    var problem: String?
}
struct RunQuery: Codable, Equatable, Sendable {
    var connection: String
    var sql: String
    /// The user answered the sheet. Without this the run is read-only, whatever the connection allows.
    var confirmed: Bool
}
struct CancelQuery: Codable, Equatable, Sendable { var connection: String }
struct CopyText: Codable, Equatable, Sendable { var text: String }

/// The reply to aiAskRead.
struct AskNotes: Codable, Equatable, Sendable {
    var passages: [AskPassage]
    var context: [AIPreparedContext]
}

/// Notes chosen for a change across notes.
struct AcrossRead: Codable, Equatable, Sendable { var ids: [NoteID] }

/// One note as it stands, or why it stays out.
struct AcrossNote: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String?
    var digest: String?
    var problem: String?
}

/// The reply to aiAcrossRead.
struct AcrossNotes: Codable, Equatable, Sendable {
    var notes: [AcrossNote]
    var context: [AIPreparedContext]
}

/// One note's accepted text, with the digest of the bytes it was made from.
struct AcrossEdit: Codable, Equatable, Sendable {
    var id: NoteID
    var digest: String
    var text: String
    var authorship: [AuthorshipSpan]?
}

struct AcrossApply: Codable, Equatable, Sendable { var edits: [AcrossEdit] }

struct AcrossHeld: Codable, Equatable, Sendable {
    var id: NoteID
    var reason: String
}

/// The reply to aiAcrossApply and aiAcrossUndo.
struct AcrossResult: Codable, Equatable, Sendable {
    var applied: [NoteID]
    var held: [AcrossHeld]
}

struct AIAcrossUndo: Codable, Equatable, Sendable {}

struct AICancel: Codable, Equatable, Sendable { var run: Int }
struct AIText: Codable, Equatable, Sendable {
    var run: Int
    var text: String
}

enum AIFinishKind: String, Codable, Sendable { case done, cancelled, length, refused, failed }

struct AIFinishRow: Codable, Equatable, Sendable {
    var kind: AIFinishKind
    var reason: String?
}

struct AIUsageRow: Codable, Equatable, Sendable {
    var input: Int
    var output: Int
    var cacheRead: Int
    var cacheWrite = 0
}

struct AIDone: Codable, Equatable, Sendable {
    var run: Int
    var finish: AIFinishRow
    var usage: AIUsageRow?
}

struct AIClaudeState: Codable, Equatable, Sendable {
    var model: String
    var rates: AIRates
    var pricesDate: String
    /// What native adds to every run before the note, so the page's estimate counts it (M25-P3-2).
    var promptBytes: Int?
    /// The provider's name for the Send bar, when it is not Claude (M41.15).
    var provider: String?
}

/// Whether the page shows AI commands, and what it needs to say what a Claude run costs. Off shows none.
struct SetAI: Codable, Equatable, Sendable {
    var enabled: Bool
    var claude: AIClaudeState?
    /// Complete as I Type is on, which the page hears only with On this Mac chosen (M41.11).
    var complete: Bool?

    static func state(choice: AIChoice, model: ClaudeModel, hostedModel: String = "", complete: Bool = false) -> SetAI {
        switch choice {
        case .off: return SetAI(enabled: false)
        case .onDevice: return SetAI(enabled: true, complete: complete ? true : nil)
        case .claude: return SetAI(enabled: true, claude: AIClaudeState(model: model.rawValue, rates: AIPrices.rates(for: model), pricesDate: AIPrices.date, promptBytes: AICommand.promptBytes))
        // A local run costs nothing, so the page hears no price, and each run says it stays on this Mac.
        case .local: return SetAI(enabled: true)
        case .openAI, .gemini, .openRouter:
            guard let service = choice.hosted else { return SetAI(enabled: true) }
            let (chosen, rates) = service.priced(hostedModel)
            return SetAI(enabled: true, claude: AIClaudeState(model: chosen, rates: rates, pricesDate: HostedService.pricesDate, promptBytes: AICommand.promptBytes, provider: service.name))
        }
    }
}

enum PaletteOutcome: String, Codable, Sendable { case nothing, page, native }

/// What the palette did as it closed. `native` asks native to run the command `id`.
struct PaletteClosed: Codable, Equatable, Sendable {
    var ran: PaletteOutcome
    var id: String?
}

/// The page's answer to renderHTML: the open note as one self-contained HTML document.
struct RenderedHTML: Codable, Equatable, Sendable {
    var title: String
    var html: String
    /// The note as plain text with its answers, for Export as Plain Text (M14.16).
    var text: String = ""
    /// The note for PDF and Print when its conditional sections differ from the HTML's (M24.48).
    var print: String? = nil
    /// The document Export… as HTML writes when it differs from `html`, which a note's HTML blocks
    /// make it do: each block a sandboxed frame that runs in a browser (M38.4).
    var file: String? = nil
}

/// The page's answer to renderDiagram (M24.14): one diagram as an SVG that stands alone in a file,
/// its size in points, and a name for the file with no extension.
struct RenderedDiagram: Codable, Equatable, Sendable {
    var name: String
    var svg: String
    var width: Double
    var height: Double
}

/// An image a note shows: its path in the notes folder and its file name in an export's `attachments/`.
struct BundleImage: Codable, Equatable, Sendable {
    var path: String
    var name: String
}

/// The page's answer to markdownBundle (M15.3): the note's text with its images pointed at
/// `attachments/`, and the images to copy there.
struct MarkdownBundle: Codable, Equatable, Sendable {
    var title: String
    var text: String
    var images: [BundleImage]
}

/// A note that links to the open one, for the footer's list (M16.2).
struct BacklinkNote: Codable, Equatable, Sendable {
    var id: NoteID
    var title: String
    var folder: String
}

/// The open note's links that lead nowhere, for the Note Health panel (M16.3).
struct NoteHealthReport: Codable, Equatable, Sendable {
    var id: NoteID
    var issues: [HealthIssue]
}

/// The notes that link to `id`, the open note (M16.2), and those that mention it unlinked (M24.22).
struct Backlinks: Codable, Equatable, Sendable {
    var id: NoteID
    var notes: [BacklinkNote]
    var mentions: [MentionNote] = []
}

/// A note that names the open note's title without a link, and how many times (M24.22).
struct MentionNote: Codable, Equatable, Sendable {
    var id: NoteID
    var title: String
    var folder: String
    var count: Int
}

/// A menu-driven editor command. `text` is the query for find and findAndReplace.
struct RunCommand: Codable, Equatable, Sendable {
    var name: String
    var text: String?
}

/// The reply to save. `reason` says why a save failed or was refused.
struct SaveResult: Codable, Equatable, Sendable {
    enum Outcome: String, Codable, Sendable { case written, unchanged, stale, readOnly, failed }
    var outcome: Outcome
    var reason: String?
}

/// What happened to the text a flush returned, sent once native has written it.
struct SaveReport: Codable, Equatable, Sendable {
    var epoch: Int
    var version: Int
    var outcome: SaveResult.Outcome
    var reason: String?
}

enum NativeToWeb: Equatable, Sendable {
    case openDocument(OpenDocument)
    case applyExternalText(ApplyExternalText)
    case flush
    case saveReport(SaveReport)
    case notice(Notice)
    case markDeleted(MarkDeleted)
    case markRestored(MarkRestored)
    case closeDocument(CloseDocument)
    case noteMoved(NoteMoved)
    case setMode(SetMode)
    case setSettings(SetSettings)
    case runCommand(RunCommand)
    case commands(Commands)
    case formatBar(FormatBarIDs)
    case setPlugins(PluginsMessage)
    case macros(Macros)
    case savedCommands(SavedCommands)
    case templates(Templates)
    case snippets(SnippetsFile)
    case ownTheme(OwnTheme)
    case schemaConfig(SnippetsFile)
    case hooks(SnippetsFile)
    case showAuthorship(ShowAuthorship)
    case agentProposals(AgentProposals)
    case bindings(Bindings)
    case showShortcuts
    case showPalette
    case closePalette
    /// The folder's notes changed, so every base on the page draws again (M28.F2).
    case notesChanged
    case calcDefinitions(CalcDefinitions)
    case aiText(AIText)
    case aiDone(AIDone)
    case setAI(SetAI)
    case renderHTML
    /// Asks the page for the diagram at the caret, drawn for a file (M24.14). The page answers null and tells the user why when there is none.
    case renderDiagram
    /// Asks the page for the open note as Markdown with its images pointed at `attachments/` (M15.3).
    case markdownBundle
    /// The notes that link to the open note, for the footer (M16.2).
    case backlinks(Backlinks)
    /// Text for the caret of the open note, such as the link a Related row's Link button makes (M41.2).
    case insertText(InsertText)
    /// A piece of a chat's answer as it arrives, and the end of the turn (M41.3).
    case chatText(ChatText)
    case chatDone(ChatDone)
    case chatSearch(ChatSearch)
    case chatTools(ChatTools)
    case chatToolAsk(ChatToolAsk)
    case chatToolCall(ChatToolCall)
    /// The open note's links that lead nowhere, for the Note Health panel (M16.3).
    case noteHealth(NoteHealthReport)
    /// Asks the page for a base's filter, for a saved search (M28.8).
    case readBaseFilter(ReadBaseFilter)
    case renderNote(RenderNote)
    case taggedDocument(TaggedDocumentRequest)
    case transcript(Transcript)
    /// Asks the page for the edits that rename a table or a column in each note given (M22.5).
    case planSchemaRename(PlanSchemaRename)
    case convertDocument(ConvertDocument)
}

struct Ready: Codable, Equatable, Sendable { var bundleHash: String }

/// The open note's text from the heading above the caret to the next heading, sent 500 ms after the caret moves to another section (M41.2).
struct CaretSection: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
}

struct InsertText: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
}

/// A turn of the chat `chat`, a UUID, with the open note's text, its protected passages already
/// placeholders, and the user's question (M41.3). `adds` names the notes and folders the chat's
/// list holds besides the open note, a folder's path ending in a slash (M41.4).
struct ChatSend: Codable, Equatable, Sendable {
    var chat: String
    var note: NoteID?
    var text: String
    var question: String
    var adds: [String]? = nil
    /// Chat's Web Search switch was on, which counts only with Claude (M41.20).
    var webSearch: Bool? = nil
    /// The passages All notes found that the list still held at Send, which native reads again (M50.7).
    var passages: [ChatPassageRef]? = nil
    /// The list still held All notes' count from the index, which native works out again (M50.8).
    var count: Bool? = nil
    /// The list holds All notes, so a model that takes tools may search and read the notes (M50.9).
    var notes: Bool? = nil
}

/// Chat's All notes row asks what this question would send (M50.7).
struct ChatFind: Codable, Equatable, Sendable {
    var chat: String
    var question: String
    /// Notes the answer that missed already had, which Search Harder leaves out (M50.10).
    var excluding: [String]? = nil
}

/// A passage All notes would send: its note, its heading, the hash of its section in the section
/// store, and the words that go, which the provider's budget may cut short of the section.
struct ChatPassage: Codable, Equatable, Sendable {
    var note: String
    var heading: String?
    var hash: String
    var words: Int
}

/// The reply to chatFind, best first, and the count from the index a "how many" question asks for (M50.8).
struct ChatFound: Codable, Equatable, Sendable {
    var passages: [ChatPassage]
    var count: String? = nil
    /// What the model may read with Margin's note tools, when the provider takes tools (M50.9).
    var reads: ChatReads? = nil
}

/// The rounds and words of notes a turn may read with Margin's note tools.
struct ChatReads: Codable, Equatable, Sendable {
    var rounds: Int
    var words: Int
}

/// A passage a turn sends, named by its note, its section's hash and its words. Native reads the
/// section again from the store and checks the note's rules, so the page decides nothing that leaves.
struct ChatPassageRef: Codable, Equatable, Sendable {
    var note: String
    var hash: String
    var words: Int
}

/// `@` in the chat field picked these notes or folders, a folder's path ending in a slash (M41.4).
struct ChatAdd: Codable, Equatable, Sendable {
    var paths: [String]
}

/// One row of a chat's list as it would go: the words and notes the folder's rules let through,
/// how many they kept out, and why nothing goes when nothing does.
struct ChatAddition: Codable, Equatable, Sendable {
    var path: String
    var words: Int
    var notes: Int
    var keptOut: Int
    var problem: String?
    /// The folder holds more words than the provider's room, so each question searches it and
    /// `words` is the most that goes (M50.10).
    var searched: Bool? = nil
}

/// The reply to chatAdd, a row for each path in the order asked.
struct ChatAdded: Codable, Equatable, Sendable {
    var rows: [ChatAddition]
}

struct ChatText: Codable, Equatable, Sendable {
    var chat: String
    var text: String
}

struct ChatListRequest: Codable, Equatable, Sendable {}

struct ChatOpen: Codable, Equatable, Sendable { var chat: String }

/// The reply to chatList: the newest chats first, each by its id and first question.
struct ChatList: Codable, Equatable, Sendable {
    var chats: [ChatEntry]
}

struct ChatEntry: Codable, Equatable, Sendable {
    var id: String
    var title: String
}

/// The reply to chatOpen: the chat's turns, none for a chat Margin does not have.
struct ChatOpened: Codable, Equatable, Sendable {
    var turns: [ChatTurn]
}

/// How the turn ended, and on this Mac the line that says how many earlier turns were left out.
struct ChatDone: Codable, Equatable, Sendable {
    var chat: String
    var finish: AIFinishRow
    var leftOut: String?
    /// The notes that went with the turn, by path, which the answer's quotes are checked against (M41.5).
    var notes: [String]?
    /// The pages the answer cites, each once, in the order it cites them (M41.20).
    var sources: [AIPage]?
}

/// A tool a chat may call (M41.21): the server that offers it, its own name, and whether it only reads.
struct ChatToolRow: Codable, Equatable, Sendable {
    var server: String
    var name: String
    var readOnly: Bool
}

/// The tools a chat may call, sent when its servers have started.
struct ChatTools: Codable, Equatable, Sendable {
    var chat: String
    var tools: [ChatToolRow]
}

/// A call that changes something waits for the user, with its arguments as JSON.
struct ChatToolAsk: Codable, Equatable, Sendable {
    var chat: String
    var id: String
    var server: String
    var tool: String
    var arguments: String
}

/// A call that ran, or that the user denied, or that failed, with what it gave back.
struct ChatToolCall: Codable, Equatable, Sendable {
    enum State: String, Codable, Sendable { case ran, denied, failed }
    var chat: String
    var id: String
    var server: String
    var tool: String
    var arguments: String
    var result: String
    var state: State
}

/// Allow Once or Deny for a call that asked.
struct ChatToolAnswer: Codable, Equatable, Sendable {
    var chat: String
    var id: String
    var allow: Bool
}

/// The chat closed, or a new one started, so its servers stop.
struct ChatClose: Codable, Equatable, Sendable {
    var chat: String
}

/// A web search Claude ran in a chat turn, with the pages it read or why none came (M41.20).
struct ChatSearch: Codable, Equatable, Sendable {
    var chat: String
    var query: String
    var pages: [AIPage]
    var problem: String?
}

/// Recognize Text (M41.6): the image or PDF the note links at the caret, by the path the link names.
struct RecognizeTextRequest: Codable, Equatable, Sendable {
    var id: NoteID
    var path: String
}

/// Transcribe Audio… (M41.8): a recording's transcript, to land below the line that links it, by its path from the notes folder.
struct Transcript: Codable, Equatable, Sendable {
    /// The note the recording was linked in, where alone its transcript lands.
    var id: NoteID
    var path: String
    var markdown: String
}

/// Complete as I Type (M41.11): the paragraph up to the caret and the heading it sits under, and the rest of the sentence, empty when none.
struct AICompleteRequest: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
    var heading: String
}

struct AICompletion: Codable, Equatable, Sendable {
    var text: String
}

/// Describe Image (M41.7): the image the note links at the caret, by the path the link names.
struct ImageRequest: Codable, Equatable, Sendable {
    var id: NoteID
    var path: String
}

/// What the Send bar names before Describe Image sends the image, or why it cannot go.
struct ImageToDescribe: Codable, Equatable, Sendable {
    var name: String?
    var bytes: Int?
    var tokens: Int?
    var problem: String?
}

/// Claude's alt text and caption for an image, or why there are none.
struct ImageDescribed: Codable, Equatable, Sendable {
    var alt: String?
    var caption: String?
    var problem: String?
}

/// What Recognize Text read, as Markdown, or why it read nothing.
struct TextRecognized: Codable, Equatable, Sendable {
    var markdown: String?
    var problem: String?
}

/// Save Chat as Note (M41.5): the chat to write into the notes folder.
struct ChatSave: Codable, Equatable, Sendable {
    var chat: String
}

/// The note a saved chat became, or why there is none.
struct ChatSaved: Codable, Equatable, Sendable {
    var title: String?
    var problem: String?
}

struct Save: Codable, Equatable, Sendable {
    var id: NoteID
    var epoch: Int
    var version: Int
    var text: String
    /// Nil for a note with no record. An empty list clears one.
    var authorship: [AuthorshipSpan]?
}

struct OpenLink: Codable, Equatable, Sendable { var href: String }

struct OpenWikiLink: Codable, Equatable, Sendable {
    var target: String
    var create: Bool
}

/// Asks native to link the unlinked mentions of the open note `id` in `note` (M24.221).
struct LinkMentions: Codable, Equatable, Sendable {
    var id: NoteID
    var epoch: Int
    var note: NoteID
}

/// Asks native for every open task across notes (M24.24).
struct ListTasks: Codable, Equatable, Sendable {}

/// Asks native for the notes folder's agent instruction files (M24.57).
struct ReadAgentFiles: Codable, Equatable, Sendable {}

/// Asks native to open an agent instruction file Margin lists, or show a hidden one in Finder.
struct ShowAgentFile: Codable, Equatable, Sendable {
    var path: String
}

/// Asks native for the layouts saved for this notes folder (M24.60).
struct ListLayouts: Codable, Equatable, Sendable {}

/// Insert Snippet from Repository… (M36.4): a file's lines in a repository of the open workspace.
struct ReadRepoLines: Codable, Equatable, Sendable {
    var repository: String
    var path: String
    var from: Int
    var to: Int
}

struct PickRepoFile: Codable, Equatable, Sendable {
    var repository: String
}

struct ListRepositories: Codable, Equatable, Sendable {}

/// The reply to readRepoLines: the lines and the first 12 hex digits of their SHA-256, or why not.
struct RepoLines: Codable, Equatable, Sendable {
    var text: String?
    var sha: String?
    var problem: String?
}

/// The reply to pickRepoFile: the path of the file the user picked in the repository, or none.
struct RepoFilePicked: Codable, Equatable, Sendable {
    var path: String?
    var problem: String?
}

struct RepositoryEntry: Codable, Equatable, Sendable {
    var name: String
}

/// The reply to listRepositories: the open workspace's repositories.
struct RepositoryList: Codable, Equatable, Sendable {
    var repositories: [RepositoryEntry]
}

/// One row of Affected Docs… (M36.5): the note, the line, what happened, and the origin or link.
struct AffectedRow: Codable, Equatable, Sendable {
    enum Kind: String, Codable, Sendable { case changed, gone, lines, link, repository }
    var note: String
    var title: String
    var line: Int
    var kind: Kind
    var origin: String
    /// The line as the note writes it, which Enter finds the snippet again by.
    var source: String
}

/// The reply to listAffected, by note and then line.
struct AffectedDocs: Codable, Equatable, Sendable {
    var rows: [AffectedRow]
}

struct ListAffected: Codable, Equatable, Sendable {}

/// Opens a note at a snippet's line, found again by its text when the note has moved on.
struct OpenAffected: Codable, Equatable, Sendable {
    var id: String
    var line: Int
    var text: String
}

/// Run in a code block (M35.3): the run's number, which Stop names, the runner's name and the block's text.
struct RunCode: Codable, Equatable, Sendable {
    var run: Int
    var language: String
    var text: String
}

struct StopCode: Codable, Equatable, Sendable {
    var run: Int
}

/// The reply to runCode: the program's output, or why it did not run.
struct CodeReply: Codable, Equatable, Sendable {
    var stdout: String?
    var stderr: String?
    var status: Int32?
    var stopped: CodeOutput.Stop?
    var stdoutCut: Bool?
    var stderrCut: Bool?
    var ms: Int?
    var problem: String?
}

/// Switch Workspace… (M34.3) asks for the list and for a switch.
struct ListWorkspaces: Codable, Equatable, Sendable {}

struct SwitchWorkspace: Codable, Equatable, Sendable {
    var path: String
}

/// Save Layout… (M24.60): the page's tabs, which is current, and the reference note, to which
/// native adds the panel's columns and size and the mode.
struct SaveLayout: Codable, Equatable, Sendable {
    var name: String
    var tabs: [String]
    var current: Int
    var reference: String?
}

/// Asks native to put a saved layout back and answer with the page's part of it.
struct LoadLayout: Codable, Equatable, Sendable {
    var name: String
}

struct DeleteLayout: Codable, Equatable, Sendable {
    var name: String
}

/// Export Section… (M24.321): the caret's section as Move Section reads it, and its Markdown
/// bundle named for its heading, for native to save in a format the save panel picks.
struct ExportSection: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
    var bundle: MarkdownBundle
}

/// Asks native for the notes folder's backups (M24.271).
struct ListBackups: Codable, Equatable, Sendable {}

/// Asks native for the notes a backup holds, by a name listBackups gave.
struct ListBackupNotes: Codable, Equatable, Sendable {
    var name: String
}

/// Asks native to put one note back from a backup.
struct RestoreFromBackup: Codable, Equatable, Sendable {
    var name: String
    var path: String
}

/// Asks native to show a backup's folder in Finder.
struct ShowBackup: Codable, Equatable, Sendable {
    var name: String
}

/// Asks native for a note's snapshots (M24.26).
struct ListSnapshots: Codable, Equatable, Sendable {
    var id: NoteID
}

/// Asks native for the .editorconfig files that apply to a note's folder (M24.52).
struct ReadEditorConfigs: Codable, Equatable, Sendable {
    var id: NoteID
}

/// Asks native for the project's Vale files for a note (M24.531).
struct ReadValeFiles: Codable, Equatable, Sendable {
    var id: NoteID
}

/// Asks native for a file inside the notes folder (M24.53): a path from the notes folder, or from
/// the note's folder when it starts with ./ or ../.
struct ReadProjectFile: Codable, Equatable, Sendable {
    var id: NoteID
    var path: String
}

/// Asks native for one snapshot's text, by a name listSnapshots gave (M24.26).
struct ReadSnapshot: Codable, Equatable, Sendable {
    var id: NoteID
    var name: String
}

/// Asks native to open `id` at its open task with `text`, the one nearest `line` (M24.24).
struct OpenTask: Codable, Equatable, Sendable {
    var id: NoteID
    var line: Int
    var text: String
}

struct PasteImage: Codable, Equatable, Sendable {
    var mime: String
    var base64: String
}

/// `[[` completion asks for every note when its list opens. The message carries nothing else.
struct ListNotes: Codable, Equatable, Sendable {}
struct ReadClipboard: Codable, Equatable, Sendable {}
struct AIPrepare: Codable, Equatable, Sendable {}

struct Perf: Codable, Equatable, Sendable {
    var name: String
    var ms: Double
}

enum WebToNative: Equatable, Sendable {
    case ready(Ready)
    case save(Save)
    case openLink(OpenLink)
    case openWikiLink(OpenWikiLink)
    case linkMentions(LinkMentions)
    case listTasks
    case readAgentFiles
    case showAgentFile(ShowAgentFile)
    case listLayouts
    case listWorkspaces
    case switchWorkspace(SwitchWorkspace)
    case runCode(RunCode)
    case stopCode(StopCode)
    case listRepositories
    case listAffected
    case openAffected(OpenAffected)
    case pickRepoFile(PickRepoFile)
    case readRepoLines(ReadRepoLines)
    case saveLayout(SaveLayout)
    case loadLayout(LoadLayout)
    case deleteLayout(DeleteLayout)
    case openTask(OpenTask)
    case exportSection(ExportSection)
    case caretSection(CaretSection)
    case chatSend(ChatSend)
    case chatToolAnswer(ChatToolAnswer)
    case chatClose(ChatClose)
    /// The pane's list of recent chats, and one chat's turns (M41.3).
    case chatList
    case chatOpen(ChatOpen)
    case chatAdd(ChatAdd)
    /// Chat's All notes row asks what a question would send (M50.7).
    case chatFind(ChatFind)
    case chatSave(ChatSave)
    case recognizeText(RecognizeTextRequest)
    case imageToDescribe(ImageRequest)
    case aiComplete(AICompleteRequest)
    case describeImage(ImageRequest)
    case listSnapshots(ListSnapshots)
    case readEditorConfigs(ReadEditorConfigs)
    case readProjectFile(ReadProjectFile)
    case readValeFiles(ReadValeFiles)
    case readSnapshot(ReadSnapshot)
    case listBackups
    case listBackupNotes(ListBackupNotes)
    case restoreFromBackup(RestoreFromBackup)
    case showBackup(ShowBackup)
    case pasteImage(PasteImage)
    case renameHeading(RenameHeading)
    case moveSection(MoveSection)
    case mergeNote(MergeNote)
    case renameSchemaName(RenameSchemaName)
    case perf(Perf)
    case listNotes
    case readClipboard
    case paletteClosed(PaletteClosed)
    case aiPrepare
    case aiDependsRead
    case agentDone(AgentDone)
    case aiAskRead(AskRead)
    case queryTarget(QueryTargetRead)
    case importSchema(ImportSchema)
    case evaluateBase(EvaluateBase)
    case openNote(OpenNote)
    case newNoteFromTemplate(NewNoteFromTemplate)
    case newBlankNote
    case readNote(ReadNote)
    /// Asks for a note's text to show beside the draft, which writes nothing (M24.171).
    case peekNote(ReadNote)
    case peekLink(PeekLink)
    case writeNote(WriteNote)
    case saveMacro(SaveMacro)
    case undoNoteWrite(UndoNoteWrite)
    case runQuery(RunQuery)
    case cancelQuery(CancelQuery)
    /// The page asks for the editor, the preview or both (M24.3), and native answers with setMode.
    case showMode(SetMode)
    case copyText(CopyText)
    case aiAcrossRead(AcrossRead)
    case aiAcrossApply(AcrossApply)
    case aiAcrossUndo
    case aiRun(AIRun)
    case aiCancel(AICancel)
}

/// The reply to flush. The page answers null when nothing is open.
struct FlushResult: Codable, Equatable, Sendable {
    var id: NoteID
    var epoch: Int
    var version: Int
    var text: String
    var authorship: [AuthorshipSpan]?
}

/// The reply to applyExternalText, with the reason when the page refused it.
struct ApplyResult: Codable, Equatable, Sendable {
    enum Refusal: String, Codable, Sendable {
        /// The page holds text native has not written, or a save native has not answered.
        case unsaved
        case otherNote
    }
    var applied: Bool
    var reason: Refusal?
}

/// The reply to pasteImage.
struct PasteImageResult: Codable, Equatable, Sendable { var relativePath: String }

/// Asks to rename the heading whose text sits between `from` and `to` in `text`, the open note as
/// the page holds it, in UTF-16 offsets (M16.8).
struct RenameHeading: Codable, Equatable, Sendable {
    var id: NoteID
    var epoch: Int
    var text: String
    var from: Int
    var to: Int
}

/// The reply to renameHeading: the edits the page makes to the open note, none when the user
/// cancelled or the request was for another opening.
struct HeadingRenamed: Codable, Equatable, Sendable { var edits: [HeadingRewrite.Edit] }

/// Asks to move the section between `from` and `to` in `text`, the open note as the page holds
/// it, in UTF-16 offsets, to a note of its own (M24.18). `body` is the new note's text, with its
/// headings raised, and `headings` the section's headings' text, its own first.
struct MoveSection: Codable, Equatable, Sendable {
    var id: NoteID
    var epoch: Int
    var text: String
    var from: Int
    var to: Int
    var body: String
    var headings: [String]
}

/// Asks to merge the open note into `into` (M24.181). Native saves it, asks, and opens `into` after.
struct MergeNote: Codable, Equatable, Sendable {
    var id: NoteID
    var epoch: Int
    var into: NoteID
}

/// Whether a schema rename changes a table's name or one of its columns'.
enum SchemaNameKind: String, Codable, Equatable, Sendable { case table, column }

/// Asks to rename a table, or one of a table's columns, in the open note's sql blocks and in the
/// other notes' (M22.5). `text` is the open note as the page holds it. `table` is the table's
/// name as SQL writes it, and for a table `from` is that same name.
struct RenameSchemaName: Codable, Equatable, Sendable {
    var id: NoteID
    var epoch: Int
    var text: String
    var kind: SchemaNameKind
    var table: String
    var from: String
    var to: String
}

extension RenameSchemaName {
    /// A name as it reads, without the quotes SQL writes around one that holds a blank or a capital.
    static func shown(_ name: String) -> String {
        guard name.count >= 2, name.hasPrefix("\""), name.hasSuffix("\"") else { return name }
        return name.dropFirst().dropLast().replacingOccurrences(of: "\"\"", with: "\"")
    }
}

/// The reply to renameSchemaName: the edits the page makes to the open note, none when the
/// request was for another opening or nothing holds the name.
struct SchemaNameRenamed: Codable, Equatable, Sendable { var edits: [HeadingRewrite.Edit] }

/// A note's text as native read it, for the page to plan a rename in.
struct RenameNote: Codable, Equatable, Sendable {
    var id: NoteID
    var text: String
}

/// Asks the page, which holds the SQL reader, where a rename changes each note.
struct PlanSchemaRename: Codable, Equatable, Sendable {
    var kind: SchemaNameKind
    var table: String
    var from: String
    var to: String
    var notes: [RenameNote]
}

/// One note's share of a rename: its edits in UTF-16 offsets, and how many there are.
struct NoteRenameEdits: Codable, Equatable, Sendable {
    var id: NoteID
    var changes: [HeadingRewrite.Edit]
    var count: Int
    /// The note's schema already has the new name, so the rename would leave two of it there (M22-P2.7).
    var clash: Bool?
}

/// The reply to planSchemaRename. A note with nothing to change is left out.
struct SchemaRenamePlan: Codable, Equatable, Sendable { var edits: [NoteRenameEdits] }

/// Asks the page, which holds the HTML converter, for a document's Markdown (M24.10).
struct ConvertDocument: Codable, Equatable, Sendable { var html: String }

/// The reply to convertDocument: the Markdown, and what the page saw in the HTML that Markdown cannot hold.
struct ConvertedDocument: Codable, Equatable, Sendable {
    var markdown: String
    var losses: [ImportLoss]
}

/// The reply to listNotes: every note in the notes folder, sorted by path.
struct NoteListResult: Codable, Equatable, Sendable { var ids: [NoteID] }

/// The reply to readClipboard: the clipboard's plain text, or nothing when it holds none.
struct ClipboardResult: Codable, Equatable, Sendable { var text: String }

struct AIPreparedContext: Codable, Equatable, Sendable {
    var title: String
    var words: Int
    var bytes: Int
}

/// The reply to aiPrepare. `refusal` says why the note stays out of AI, and `context` names what
/// would go with the run, so the page can show both before anything leaves.
struct AIPrepared: Codable, Equatable, Sendable {
    var refusal: String?
    var context: [AIPreparedContext]
}

private enum TypeKey: String, CodingKey { case type }

private struct AnyKey: CodingKey {
    let stringValue: String
    var intValue: Int? { nil }
    init(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { nil }
}

/// A message whose epoch counts openings and whose version counts edits, so a negative one is refused.
protocol Versioned {
    var epoch: Int { get }
    var version: Int { get }
}
extension Save: Versioned {}
extension FlushResult: Versioned {}

private func refused(_ decoder: Decoder, _ reason: String) -> DecodingError {
    DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: reason))
}

/// Decodes a flat payload from the page and refuses fields it does not model and negative
/// versions, as the Reader in protocol.ts does. `envelope` names keys the wrapper owns.
private func decodeStrict<T: Decodable>(_ type: T.Type, from decoder: Decoder, envelope: Set<String> = []) throws -> T {
    let value = try T(from: decoder)
    let fields = Set(Mirror(reflecting: value).children.compactMap(\.label)).union(envelope)
    if let unknown = try decoder.container(keyedBy: AnyKey.self).allKeys.map(\.stringValue).filter({ !fields.contains($0) }).sorted().first {
        throw refused(decoder, "unknown field \(unknown)")
    }
    if let versioned = value as? Versioned {
        if versioned.version < 0 { throw refused(decoder, "version must not be negative") }
        if versioned.epoch < 0 { throw refused(decoder, "epoch must not be negative") }
    }
    return value
}

private struct StrictReply<T: Decodable>: Decodable {
    let value: T
    init(from decoder: Decoder) throws { value = try decodeStrict(T.self, from: decoder) }
}

/// Decodes a message the page posted, as WKScriptMessage hands it over.
func decodeWebToNative(_ body: Any) throws -> WebToNative {
    try JSONDecoder().decode(WebToNative.self, from: JSONSerialization.data(withJSONObject: body))
}

/// Decodes the page's reply to a native call.
func decodeReply<T: Decodable>(_ type: T.Type, from body: Any) throws -> T {
    // JSONSerialization raises an Objective-C exception, which Swift cannot catch, for a value JSON
    // cannot hold, and for null unless fragments are allowed.
    guard JSONSerialization.isValidJSONObject([body]) else {
        throw DecodingError.dataCorrupted(DecodingError.Context(codingPath: [], debugDescription: "the reply is not JSON"))
    }
    return try JSONDecoder().decode(StrictReply<T>.self, from: JSONSerialization.data(withJSONObject: body, options: .fragmentsAllowed)).value
}

/// Why a page message or reply was refused, in the words protocol.ts uses.
func refusalReason(_ error: any Error) -> String {
    switch error {
    case DecodingError.keyNotFound(let key, _): "missing field \(key.stringValue)"
    case DecodingError.dataCorrupted(let context): context.debugDescription
    case DecodingError.typeMismatch(_, let context), DecodingError.valueNotFound(_, let context):
        "wrong or missing value for \(context.codingPath.map(\.stringValue).joined(separator: "."))"
    default: String(describing: error)
    }
}

private func unknownType(_ type: String, in decoder: Decoder) -> DecodingError {
    DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "unknown message type \(type)"))
}

extension NativeToWeb: Codable {
    init(from decoder: Decoder) throws {
        let type = try decoder.container(keyedBy: TypeKey.self).decode(String.self, forKey: .type)
        switch type {
        case "openDocument": self = .openDocument(try OpenDocument(from: decoder))
        case "applyExternalText": self = .applyExternalText(try ApplyExternalText(from: decoder))
        case "flush": self = .flush
        case "saveReport": self = .saveReport(try SaveReport(from: decoder))
        case "notice": self = .notice(try Notice(from: decoder))
        case "markDeleted": self = .markDeleted(try MarkDeleted(from: decoder))
        case "markRestored": self = .markRestored(try MarkRestored(from: decoder))
        case "closeDocument": self = .closeDocument(try CloseDocument(from: decoder))
        case "noteMoved": self = .noteMoved(try NoteMoved(from: decoder))
        case "setMode": self = .setMode(try SetMode(from: decoder))
        case "setSettings": self = .setSettings(try SetSettings(from: decoder))
        case "runCommand": self = .runCommand(try RunCommand(from: decoder))
        case "commands": self = .commands(try Commands(from: decoder))
        case "formatBar": self = .formatBar(try FormatBarIDs(from: decoder))
        case "setPlugins": self = .setPlugins(try PluginsMessage(from: decoder))
        case "macros": self = .macros(try Macros(from: decoder))
        case "savedCommands": self = .savedCommands(try SavedCommands(from: decoder))
        case "templates": self = .templates(try Templates(from: decoder))
        case "snippets": self = .snippets(try SnippetsFile(from: decoder))
        case "ownTheme": self = .ownTheme(try OwnTheme(from: decoder))
        case "schemaConfig": self = .schemaConfig(try SnippetsFile(from: decoder))
        case "hooks": self = .hooks(try SnippetsFile(from: decoder))
        case "planSchemaRename": self = .planSchemaRename(try PlanSchemaRename(from: decoder))
        case "convertDocument": self = .convertDocument(try ConvertDocument(from: decoder))
        case "showAuthorship": self = .showAuthorship(try ShowAuthorship(from: decoder))
        case "agentProposals": self = .agentProposals(try AgentProposals(from: decoder))
        case "bindings": self = .bindings(try Bindings(from: decoder))
        case "showShortcuts": self = .showShortcuts
        case "showPalette": self = .showPalette
        case "closePalette": self = .closePalette
        case "notesChanged": self = .notesChanged
        case "calcDefinitions": self = .calcDefinitions(try decodeStrict(CalcDefinitions.self, from: decoder, envelope: ["type"]))
        case "aiText": self = .aiText(try AIText(from: decoder))
        case "aiDone": self = .aiDone(try AIDone(from: decoder))
        case "setAI": self = .setAI(try SetAI(from: decoder))
        case "renderHTML": self = .renderHTML
        case "renderDiagram": self = .renderDiagram
        case "markdownBundle": self = .markdownBundle
        case "backlinks": self = .backlinks(try decodeStrict(Backlinks.self, from: decoder, envelope: ["type"]))
        case "insertText": self = .insertText(try decodeStrict(InsertText.self, from: decoder, envelope: ["type"]))
        case "chatText": self = .chatText(try decodeStrict(ChatText.self, from: decoder, envelope: ["type"]))
        case "chatDone": self = .chatDone(try decodeStrict(ChatDone.self, from: decoder, envelope: ["type"]))
        case "chatSearch": self = .chatSearch(try decodeStrict(ChatSearch.self, from: decoder, envelope: ["type"]))
        case "chatTools": self = .chatTools(try decodeStrict(ChatTools.self, from: decoder, envelope: ["type"]))
        case "chatToolAsk": self = .chatToolAsk(try decodeStrict(ChatToolAsk.self, from: decoder, envelope: ["type"]))
        case "chatToolCall": self = .chatToolCall(try decodeStrict(ChatToolCall.self, from: decoder, envelope: ["type"]))
        case "noteHealth": self = .noteHealth(try decodeStrict(NoteHealthReport.self, from: decoder, envelope: ["type"]))
        case "readBaseFilter": self = .readBaseFilter(try decodeStrict(ReadBaseFilter.self, from: decoder, envelope: ["type"]))
        case "renderNote": self = .renderNote(try decodeStrict(RenderNote.self, from: decoder, envelope: ["type"]))
        case "taggedDocument": self = .taggedDocument(try decodeStrict(TaggedDocumentRequest.self, from: decoder, envelope: ["type"]))
        case "transcript": self = .transcript(try decodeStrict(Transcript.self, from: decoder, envelope: ["type"]))
        default: throw unknownType(type, in: decoder)
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: TypeKey.self)
        switch self {
        case .openDocument(let payload):
            try container.encode("openDocument", forKey: .type)
            try payload.encode(to: encoder)
        case .applyExternalText(let payload):
            try container.encode("applyExternalText", forKey: .type)
            try payload.encode(to: encoder)
        case .flush:
            try container.encode("flush", forKey: .type)
        case .saveReport(let payload):
            try container.encode("saveReport", forKey: .type)
            try payload.encode(to: encoder)
        case .notice(let payload):
            try container.encode("notice", forKey: .type)
            try payload.encode(to: encoder)
        case .markDeleted(let payload):
            try container.encode("markDeleted", forKey: .type)
            try payload.encode(to: encoder)
        case .markRestored(let payload):
            try container.encode("markRestored", forKey: .type)
            try payload.encode(to: encoder)
        case .closeDocument(let payload):
            try container.encode("closeDocument", forKey: .type)
            try payload.encode(to: encoder)
        case .noteMoved(let payload):
            try container.encode("noteMoved", forKey: .type)
            try payload.encode(to: encoder)
        case .setMode(let payload):
            try container.encode("setMode", forKey: .type)
            try payload.encode(to: encoder)
        case .setSettings(let payload):
            try container.encode("setSettings", forKey: .type)
            try payload.encode(to: encoder)
        case .runCommand(let payload):
            try container.encode("runCommand", forKey: .type)
            try payload.encode(to: encoder)
        case .commands(let payload):
            try container.encode("commands", forKey: .type)
            try payload.encode(to: encoder)
        case .formatBar(let payload):
            try container.encode("formatBar", forKey: .type)
            try payload.encode(to: encoder)
        case .setPlugins(let payload):
            try container.encode("setPlugins", forKey: .type)
            try payload.encode(to: encoder)
        case .macros(let payload):
            try container.encode("macros", forKey: .type)
            try payload.encode(to: encoder)
        case .savedCommands(let payload):
            try container.encode("savedCommands", forKey: .type)
            try payload.encode(to: encoder)
        case .templates(let payload):
            try container.encode("templates", forKey: .type)
            try payload.encode(to: encoder)
        case .snippets(let payload):
            try container.encode("snippets", forKey: .type)
            try payload.encode(to: encoder)
        case .ownTheme(let payload):
            try container.encode("ownTheme", forKey: .type)
            try payload.encode(to: encoder)
        case .schemaConfig(let payload):
            try container.encode("schemaConfig", forKey: .type)
            try payload.encode(to: encoder)
        case .hooks(let payload):
            try container.encode("hooks", forKey: .type)
            try payload.encode(to: encoder)
        case .planSchemaRename(let payload):
            try container.encode("planSchemaRename", forKey: .type)
            try payload.encode(to: encoder)
        case .convertDocument(let payload):
            try container.encode("convertDocument", forKey: .type)
            try payload.encode(to: encoder)
        case .showAuthorship(let payload):
            try container.encode("showAuthorship", forKey: .type)
            try payload.encode(to: encoder)
        case .agentProposals(let payload):
            try container.encode("agentProposals", forKey: .type)
            try payload.encode(to: encoder)
        case .bindings(let payload):
            try container.encode("bindings", forKey: .type)
            try payload.encode(to: encoder)
        case .showShortcuts:
            try container.encode("showShortcuts", forKey: .type)
        case .showPalette:
            try container.encode("showPalette", forKey: .type)
        case .closePalette:
            try container.encode("closePalette", forKey: .type)
        case .notesChanged:
            try container.encode("notesChanged", forKey: .type)
        case .aiText(let payload):
            try container.encode("aiText", forKey: .type)
            try payload.encode(to: encoder)
        case .aiDone(let payload):
            try container.encode("aiDone", forKey: .type)
            try payload.encode(to: encoder)
        case .setAI(let payload):
            try container.encode("setAI", forKey: .type)
            try payload.encode(to: encoder)
        case .renderHTML:
            try container.encode("renderHTML", forKey: .type)
        case .renderDiagram:
            try container.encode("renderDiagram", forKey: .type)
        case .markdownBundle:
            try container.encode("markdownBundle", forKey: .type)
        case .backlinks(let payload):
            try container.encode("backlinks", forKey: .type)
            try payload.encode(to: encoder)
        case .insertText(let payload):
            try container.encode("insertText", forKey: .type)
            try payload.encode(to: encoder)
        case .chatText(let payload):
            try container.encode("chatText", forKey: .type)
            try payload.encode(to: encoder)
        case .chatDone(let payload):
            try container.encode("chatDone", forKey: .type)
            try payload.encode(to: encoder)
        case .chatSearch(let payload):
            try container.encode("chatSearch", forKey: .type)
            try payload.encode(to: encoder)
        case .chatTools(let payload):
            try container.encode("chatTools", forKey: .type)
            try payload.encode(to: encoder)
        case .chatToolAsk(let payload):
            try container.encode("chatToolAsk", forKey: .type)
            try payload.encode(to: encoder)
        case .chatToolCall(let payload):
            try container.encode("chatToolCall", forKey: .type)
            try payload.encode(to: encoder)
        case .noteHealth(let payload):
            try container.encode("noteHealth", forKey: .type)
            try payload.encode(to: encoder)
        case .readBaseFilter(let payload):
            try container.encode("readBaseFilter", forKey: .type)
            try payload.encode(to: encoder)
        case .renderNote(let payload):
            try container.encode("renderNote", forKey: .type)
            try payload.encode(to: encoder)
        case .taggedDocument(let payload):
            try container.encode("taggedDocument", forKey: .type)
            try payload.encode(to: encoder)
        case .transcript(let payload):
            try container.encode("transcript", forKey: .type)
            try payload.encode(to: encoder)
        case .calcDefinitions(let payload):
            try container.encode("calcDefinitions", forKey: .type)
            try payload.encode(to: encoder)
        }
    }
}

extension WebToNative: Codable {
    init(from decoder: Decoder) throws {
        let type = try decoder.container(keyedBy: TypeKey.self).decode(String.self, forKey: .type)
        switch type {
        case "ready": self = .ready(try decodeStrict(Ready.self, from: decoder, envelope: ["type"]))
        case "save": self = .save(try decodeStrict(Save.self, from: decoder, envelope: ["type"]))
        case "openLink": self = .openLink(try decodeStrict(OpenLink.self, from: decoder, envelope: ["type"]))
        case "openWikiLink": self = .openWikiLink(try decodeStrict(OpenWikiLink.self, from: decoder, envelope: ["type"]))
        case "linkMentions": self = .linkMentions(try decodeStrict(LinkMentions.self, from: decoder, envelope: ["type"]))
        case "listTasks":
            _ = try decodeStrict(ListTasks.self, from: decoder, envelope: ["type"])
            self = .listTasks
        case "readAgentFiles":
            _ = try decodeStrict(ReadAgentFiles.self, from: decoder, envelope: ["type"])
            self = .readAgentFiles
        case "showAgentFile": self = .showAgentFile(try decodeStrict(ShowAgentFile.self, from: decoder, envelope: ["type"]))
        case "listLayouts":
            _ = try decodeStrict(ListLayouts.self, from: decoder, envelope: ["type"])
            self = .listLayouts
        case "listWorkspaces":
            _ = try decodeStrict(ListWorkspaces.self, from: decoder, envelope: ["type"])
            self = .listWorkspaces
        case "switchWorkspace": self = .switchWorkspace(try decodeStrict(SwitchWorkspace.self, from: decoder, envelope: ["type"]))
        case "runCode": self = .runCode(try decodeStrict(RunCode.self, from: decoder, envelope: ["type"]))
        case "stopCode": self = .stopCode(try decodeStrict(StopCode.self, from: decoder, envelope: ["type"]))
        case "listRepositories":
            _ = try decodeStrict(ListRepositories.self, from: decoder, envelope: ["type"])
            self = .listRepositories
        case "listAffected":
            _ = try decodeStrict(ListAffected.self, from: decoder, envelope: ["type"])
            self = .listAffected
        case "openAffected": self = .openAffected(try decodeStrict(OpenAffected.self, from: decoder, envelope: ["type"]))
        case "pickRepoFile": self = .pickRepoFile(try decodeStrict(PickRepoFile.self, from: decoder, envelope: ["type"]))
        case "readRepoLines": self = .readRepoLines(try decodeStrict(ReadRepoLines.self, from: decoder, envelope: ["type"]))
        case "saveLayout": self = .saveLayout(try decodeStrict(SaveLayout.self, from: decoder, envelope: ["type"]))
        case "loadLayout": self = .loadLayout(try decodeStrict(LoadLayout.self, from: decoder, envelope: ["type"]))
        case "deleteLayout": self = .deleteLayout(try decodeStrict(DeleteLayout.self, from: decoder, envelope: ["type"]))
        case "openTask": self = .openTask(try decodeStrict(OpenTask.self, from: decoder, envelope: ["type"]))
        case "exportSection": self = .exportSection(try decodeStrict(ExportSection.self, from: decoder, envelope: ["type"]))
        case "caretSection": self = .caretSection(try decodeStrict(CaretSection.self, from: decoder, envelope: ["type"]))
        case "chatSend": self = .chatSend(try decodeStrict(ChatSend.self, from: decoder, envelope: ["type"]))
        case "chatToolAnswer": self = .chatToolAnswer(try decodeStrict(ChatToolAnswer.self, from: decoder, envelope: ["type"]))
        case "chatClose": self = .chatClose(try decodeStrict(ChatClose.self, from: decoder, envelope: ["type"]))
        case "chatList":
            _ = try decodeStrict(ChatListRequest.self, from: decoder, envelope: ["type"])
            self = .chatList
        case "chatOpen": self = .chatOpen(try decodeStrict(ChatOpen.self, from: decoder, envelope: ["type"]))
        case "chatAdd": self = .chatAdd(try decodeStrict(ChatAdd.self, from: decoder, envelope: ["type"]))
        case "chatFind": self = .chatFind(try decodeStrict(ChatFind.self, from: decoder, envelope: ["type"]))
        case "chatSave": self = .chatSave(try decodeStrict(ChatSave.self, from: decoder, envelope: ["type"]))
        case "recognizeText": self = .recognizeText(try decodeStrict(RecognizeTextRequest.self, from: decoder, envelope: ["type"]))
        case "imageToDescribe": self = .imageToDescribe(try decodeStrict(ImageRequest.self, from: decoder, envelope: ["type"]))
        case "aiComplete": self = .aiComplete(try decodeStrict(AICompleteRequest.self, from: decoder, envelope: ["type"]))
        case "describeImage": self = .describeImage(try decodeStrict(ImageRequest.self, from: decoder, envelope: ["type"]))
        case "listSnapshots": self = .listSnapshots(try decodeStrict(ListSnapshots.self, from: decoder, envelope: ["type"]))
        case "readEditorConfigs": self = .readEditorConfigs(try decodeStrict(ReadEditorConfigs.self, from: decoder, envelope: ["type"]))
        case "readProjectFile": self = .readProjectFile(try decodeStrict(ReadProjectFile.self, from: decoder, envelope: ["type"]))
        case "readValeFiles": self = .readValeFiles(try decodeStrict(ReadValeFiles.self, from: decoder, envelope: ["type"]))
        case "readSnapshot": self = .readSnapshot(try decodeStrict(ReadSnapshot.self, from: decoder, envelope: ["type"]))
        case "listBackups":
            _ = try decodeStrict(ListBackups.self, from: decoder, envelope: ["type"])
            self = .listBackups
        case "listBackupNotes": self = .listBackupNotes(try decodeStrict(ListBackupNotes.self, from: decoder, envelope: ["type"]))
        case "restoreFromBackup": self = .restoreFromBackup(try decodeStrict(RestoreFromBackup.self, from: decoder, envelope: ["type"]))
        case "showBackup": self = .showBackup(try decodeStrict(ShowBackup.self, from: decoder, envelope: ["type"]))
        case "pasteImage": self = .pasteImage(try decodeStrict(PasteImage.self, from: decoder, envelope: ["type"]))
        case "renameHeading": self = .renameHeading(try decodeStrict(RenameHeading.self, from: decoder, envelope: ["type"]))
        case "moveSection": self = .moveSection(try decodeStrict(MoveSection.self, from: decoder, envelope: ["type"]))
        case "mergeNote": self = .mergeNote(try decodeStrict(MergeNote.self, from: decoder, envelope: ["type"]))
        case "renameSchemaName": self = .renameSchemaName(try decodeStrict(RenameSchemaName.self, from: decoder, envelope: ["type"]))
        case "perf": self = .perf(try decodeStrict(Perf.self, from: decoder, envelope: ["type"]))
        case "paletteClosed": self = .paletteClosed(try decodeStrict(PaletteClosed.self, from: decoder, envelope: ["type"]))
        case "aiRun": self = .aiRun(try decodeStrict(AIRun.self, from: decoder, envelope: ["type"]))
        case "aiCancel": self = .aiCancel(try decodeStrict(AICancel.self, from: decoder, envelope: ["type"]))
        case "listNotes":
            _ = try decodeStrict(ListNotes.self, from: decoder, envelope: ["type"])
            self = .listNotes
        case "readClipboard":
            _ = try decodeStrict(ReadClipboard.self, from: decoder, envelope: ["type"])
            self = .readClipboard
        case "aiPrepare":
            _ = try decodeStrict(AIPrepare.self, from: decoder, envelope: ["type"])
            self = .aiPrepare
        case "newBlankNote":
            _ = try decodeStrict(NewBlankNote.self, from: decoder, envelope: ["type"])
            self = .newBlankNote
        case "aiDependsRead":
            _ = try decodeStrict(AIDependsRead.self, from: decoder, envelope: ["type"])
            self = .aiDependsRead
        case "agentDone": self = .agentDone(try decodeStrict(AgentDone.self, from: decoder, envelope: ["type"]))
        case "aiAskRead": self = .aiAskRead(try decodeStrict(AskRead.self, from: decoder, envelope: ["type"]))
        case "queryTarget": self = .queryTarget(try decodeStrict(QueryTargetRead.self, from: decoder, envelope: ["type"]))
        case "importSchema": self = .importSchema(try decodeStrict(ImportSchema.self, from: decoder, envelope: ["type"]))
        case "evaluateBase": self = .evaluateBase(try decodeStrict(EvaluateBase.self, from: decoder, envelope: ["type"]))
        case "openNote": self = .openNote(try decodeStrict(OpenNote.self, from: decoder, envelope: ["type"]))
        case "newNoteFromTemplate": self = .newNoteFromTemplate(try decodeStrict(NewNoteFromTemplate.self, from: decoder, envelope: ["type"]))
        case "readNote": self = .readNote(try decodeStrict(ReadNote.self, from: decoder, envelope: ["type"]))
        case "peekNote": self = .peekNote(try decodeStrict(ReadNote.self, from: decoder, envelope: ["type"]))
        case "peekLink": self = .peekLink(try decodeStrict(PeekLink.self, from: decoder, envelope: ["type"]))
        case "writeNote": self = .writeNote(try decodeStrict(WriteNote.self, from: decoder, envelope: ["type"]))
        case "saveMacro": self = .saveMacro(try decodeStrict(SaveMacro.self, from: decoder, envelope: ["type"]))
        case "undoNoteWrite": self = .undoNoteWrite(try decodeStrict(UndoNoteWrite.self, from: decoder, envelope: ["type"]))
        case "runQuery": self = .runQuery(try decodeStrict(RunQuery.self, from: decoder, envelope: ["type"]))
        case "cancelQuery": self = .cancelQuery(try decodeStrict(CancelQuery.self, from: decoder, envelope: ["type"]))
        case "showMode": self = .showMode(try decodeStrict(SetMode.self, from: decoder, envelope: ["type"]))
        case "copyText": self = .copyText(try decodeStrict(CopyText.self, from: decoder, envelope: ["type"]))
        case "aiAcrossRead": self = .aiAcrossRead(try decodeStrict(AcrossRead.self, from: decoder, envelope: ["type"]))
        case "aiAcrossApply": self = .aiAcrossApply(try decodeStrict(AcrossApply.self, from: decoder, envelope: ["type"]))
        case "aiAcrossUndo":
            _ = try decodeStrict(AIAcrossUndo.self, from: decoder, envelope: ["type"])
            self = .aiAcrossUndo
        default: throw unknownType(type, in: decoder)
        }
    }

    var type: String {
        switch self {
        case .ready: "ready"
        case .save: "save"
        case .openLink: "openLink"
        case .openWikiLink: "openWikiLink"
        case .linkMentions: "linkMentions"
        case .listTasks: "listTasks"
        case .readAgentFiles: "readAgentFiles"
        case .showAgentFile: "showAgentFile"
        case .listLayouts: "listLayouts"
        case .listWorkspaces: "listWorkspaces"
        case .switchWorkspace: "switchWorkspace"
        case .runCode: "runCode"
        case .stopCode: "stopCode"
        case .listRepositories: "listRepositories"
        case .listAffected: "listAffected"
        case .openAffected: "openAffected"
        case .pickRepoFile: "pickRepoFile"
        case .readRepoLines: "readRepoLines"
        case .saveLayout: "saveLayout"
        case .loadLayout: "loadLayout"
        case .deleteLayout: "deleteLayout"
        case .openTask: "openTask"
        case .exportSection: "exportSection"
        case .caretSection: "caretSection"
        case .chatSend: "chatSend"
        case .chatToolAnswer: "chatToolAnswer"
        case .chatClose: "chatClose"
        case .chatList: "chatList"
        case .chatOpen: "chatOpen"
        case .chatAdd: "chatAdd"
        case .chatFind: "chatFind"
        case .chatSave: "chatSave"
        case .recognizeText: "recognizeText"
        case .imageToDescribe: "imageToDescribe"
        case .aiComplete: "aiComplete"
        case .describeImage: "describeImage"
        case .listSnapshots: "listSnapshots"
        case .readEditorConfigs: "readEditorConfigs"
        case .readProjectFile: "readProjectFile"
        case .readValeFiles: "readValeFiles"
        case .readSnapshot: "readSnapshot"
        case .listBackups: "listBackups"
        case .listBackupNotes: "listBackupNotes"
        case .restoreFromBackup: "restoreFromBackup"
        case .showBackup: "showBackup"
        case .pasteImage: "pasteImage"
        case .renameHeading: "renameHeading"
        case .moveSection: "moveSection"
        case .mergeNote: "mergeNote"
        case .renameSchemaName: "renameSchemaName"
        case .perf: "perf"
        case .listNotes: "listNotes"
        case .readClipboard: "readClipboard"
        case .paletteClosed: "paletteClosed"
        case .aiPrepare: "aiPrepare"
        case .aiDependsRead: "aiDependsRead"
        case .agentDone: "agentDone"
        case .aiAskRead: "aiAskRead"
        case .queryTarget: "queryTarget"
        case .importSchema: "importSchema"
        case .evaluateBase: "evaluateBase"
        case .openNote: "openNote"
        case .newNoteFromTemplate: "newNoteFromTemplate"
        case .newBlankNote: "newBlankNote"
        case .readNote: "readNote"
        case .peekNote: "peekNote"
        case .peekLink: "peekLink"
        case .writeNote: "writeNote"
        case .saveMacro: "saveMacro"
        case .undoNoteWrite: "undoNoteWrite"
        case .runQuery: "runQuery"
        case .cancelQuery: "cancelQuery"
        case .showMode: "showMode"
        case .copyText: "copyText"
        case .aiAcrossRead: "aiAcrossRead"
        case .aiAcrossApply: "aiAcrossApply"
        case .aiAcrossUndo: "aiAcrossUndo"
        case .aiRun: "aiRun"
        case .aiCancel: "aiCancel"
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: TypeKey.self)
        try container.encode(type, forKey: .type)
        switch self {
        case .ready(let payload): try payload.encode(to: encoder)
        case .save(let payload): try payload.encode(to: encoder)
        case .openLink(let payload): try payload.encode(to: encoder)
        case .openWikiLink(let payload): try payload.encode(to: encoder)
        case .linkMentions(let payload): try payload.encode(to: encoder)
        case .openTask(let payload): try payload.encode(to: encoder)
        case .exportSection(let payload): try payload.encode(to: encoder)
        case .caretSection(let payload): try payload.encode(to: encoder)
        case .chatSend(let payload): try payload.encode(to: encoder)
        case .chatToolAnswer(let payload): try payload.encode(to: encoder)
        case .chatClose(let payload): try payload.encode(to: encoder)
        case .chatOpen(let payload): try payload.encode(to: encoder)
        case .chatAdd(let payload): try payload.encode(to: encoder)
        case .chatFind(let payload): try payload.encode(to: encoder)
        case .chatSave(let payload): try payload.encode(to: encoder)
        case .recognizeText(let payload): try payload.encode(to: encoder)
        case .imageToDescribe(let payload), .describeImage(let payload): try payload.encode(to: encoder)
        case .aiComplete(let payload): try payload.encode(to: encoder)
        case .listSnapshots(let payload): try payload.encode(to: encoder)
        case .readEditorConfigs(let payload): try payload.encode(to: encoder)
        case .readProjectFile(let payload): try payload.encode(to: encoder)
        case .readValeFiles(let payload): try payload.encode(to: encoder)
        case .readSnapshot(let payload): try payload.encode(to: encoder)
        case .listBackupNotes(let payload): try payload.encode(to: encoder)
        case .restoreFromBackup(let payload): try payload.encode(to: encoder)
        case .showBackup(let payload): try payload.encode(to: encoder)
        case .pasteImage(let payload): try payload.encode(to: encoder)
        case .renameHeading(let payload): try payload.encode(to: encoder)
        case .moveSection(let payload): try payload.encode(to: encoder)
        case .mergeNote(let payload): try payload.encode(to: encoder)
        case .renameSchemaName(let payload): try payload.encode(to: encoder)
        case .perf(let payload): try payload.encode(to: encoder)
        case .listNotes, .listTasks, .readAgentFiles, .listLayouts, .listWorkspaces, .listRepositories, .listAffected, .listBackups, .readClipboard, .aiPrepare, .aiAcrossUndo, .aiDependsRead, .chatList, .newBlankNote: break
        case .showAgentFile(let payload): try payload.encode(to: encoder)
        case .saveLayout(let payload): try payload.encode(to: encoder)
        case .switchWorkspace(let payload): try payload.encode(to: encoder)
        case .runCode(let payload): try payload.encode(to: encoder)
        case .stopCode(let payload): try payload.encode(to: encoder)
        case .pickRepoFile(let payload): try payload.encode(to: encoder)
        case .readRepoLines(let payload): try payload.encode(to: encoder)
        case .openAffected(let payload): try payload.encode(to: encoder)
        case .loadLayout(let payload): try payload.encode(to: encoder)
        case .deleteLayout(let payload): try payload.encode(to: encoder)
        case .agentDone(let payload): try payload.encode(to: encoder)
        case .aiAskRead(let payload): try payload.encode(to: encoder)
        case .queryTarget(let payload): try payload.encode(to: encoder)
        case .importSchema(let payload): try payload.encode(to: encoder)
        case .evaluateBase(let payload): try payload.encode(to: encoder)
        case .openNote(let payload): try payload.encode(to: encoder)
        case .newNoteFromTemplate(let payload): try payload.encode(to: encoder)
        case .readNote(let payload): try payload.encode(to: encoder)
        case .peekNote(let payload): try payload.encode(to: encoder)
        case .peekLink(let payload): try payload.encode(to: encoder)
        case .writeNote(let payload): try payload.encode(to: encoder)
        case .saveMacro(let payload): try payload.encode(to: encoder)
        case .undoNoteWrite(let payload): try payload.encode(to: encoder)
        case .runQuery(let payload): try payload.encode(to: encoder)
        case .cancelQuery(let payload): try payload.encode(to: encoder)
        case .showMode(let payload): try payload.encode(to: encoder)
        case .copyText(let payload): try payload.encode(to: encoder)
        case .aiAcrossRead(let payload): try payload.encode(to: encoder)
        case .aiAcrossApply(let payload): try payload.encode(to: encoder)
        case .paletteClosed(let payload): try payload.encode(to: encoder)
        case .aiRun(let payload): try payload.encode(to: encoder)
        case .aiCancel(let payload): try payload.encode(to: encoder)
        }
    }
}
