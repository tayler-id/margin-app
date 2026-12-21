import AppKit

// Release compiles neither type, so it never reads a -Margin flag or acts on a margin:// URL.
// tools/debug-surface.test.mjs holds that.

#if DEBUG || PERF_PROBES
/// Launch arguments that Debug builds accept so tests can point Margin at a temporary notes folder.
struct LaunchOptions: Equatable, Sendable {
    var notesRoot: URL?
    /// Where notes moved to the Trash go instead of the user's Trash, for tests.
    var trashFolder: URL?
    /// Where Open Notes Folder in Finder writes the folder's path instead of opening Finder, for tests.
    var finderLog: URL?
    /// Where the panel open probe writes its result. Perf and Debug builds only.
    var panelProbeOutput: URL?
    /// Shows the first-run folder question even when a folder is saved, and saves no answer.
    var firstRun = false
    /// Opens the panel once the editor is ready, for make shot.
    var showPanel = false
    /// Turns hidden syntax off once the panel opens, for make shot.
    var showMarks = false
    var withoutMarks = false
    /// Forces light or dark, for make shot.
    var appearance: NSAppearance.Name?
    /// The editor mode to show, for make shot.
    var mode: EditorMode?
    /// Opens the find bar with this query, for make shot.
    var find: String?
    /// Types this into the search field once the panel is open, for make shot.
    var search: String?
    /// Runs this editor command once the panel is open, for make shot.
    var command: String?
    /// Puts the caret after this text once the panel is open and before any command runs, for make shot.
    var caret: String?
    /// Turns AI on with a provider that always answers this, for tests.
    var aiReply: String?
    /// Shows the title bar's Update to button for this version, as if Sparkle offered it, for make shot UPDATE= (M40.3).
    var updateOffer: String?
    /// Transcribes this recording into the open note once the panel is open, for make shot AUDIO= (M41.8).
    var transcribe: String?
    /// Turns Find by meaning on and builds its index into a temp file before the panel opens, for make shot MEANING=1 (M41.2).
    var findByMeaning = false
    /// The panel's width in points, for make shot WIDTH=.
    var panelWidth: Double?
    /// Turns Agents on with a socket at this path, for make agent-live.
    var agentSocket: String?
    /// Where the cold launch probe writes the time from main to the page's ready. Perf builds.
    var launchProbeOutput: URL?
    /// Where the open probe writes how long each note of 9 MB or more in the notes folder takes to open. Perf builds.
    var openProbeOutput: URL?
    /// A note, by its path in the notes folder, to open once the page is ready, for the memory probe.
    var openAtLaunch: String?
    /// Where the memory probe reads the editor's WebContent process id, written once that note is
    /// open, so the probe measures Margin's own WebContent and no other app's.
    var webProcessOutput: URL?
    /// A SQLite file an isolated run holds as a read-only connection named probe, for the memory probe.
    var probeDatabase: String?
    /// Whether the probe connection allows writes, so a shot can show the sheet a write asks through.
    var probeWrites = false
    /// Runs the sql block holding this text once the note at launch is open, for the memory probe.
    var runQuery: String?
    /// Where each query's row count goes as it reaches the page, so the memory probe knows a result showed.
    var queryLog: URL?
    /// Folders an isolated run lists as workspaces before its notes folder, in the order given, for the e2e suite (M34.3).
    var workspaces: [URL] = []

    init(arguments: [String]) {
        if let flag = arguments.firstIndex(of: "-MarginNotesRoot"), arguments.indices.contains(flag + 1) {
            notesRoot = URL(fileURLWithPath: arguments[flag + 1], isDirectory: true)
        }
        if let flag = arguments.firstIndex(of: "-MarginTrash"), arguments.indices.contains(flag + 1) {
            trashFolder = URL(fileURLWithPath: arguments[flag + 1], isDirectory: true)
        }
        if let flag = arguments.firstIndex(of: "-MarginFinderLog"), arguments.indices.contains(flag + 1) {
            finderLog = URL(fileURLWithPath: arguments[flag + 1])
        }
        if let flag = arguments.firstIndex(of: "-MarginPanelProbe"), arguments.indices.contains(flag + 1) {
            panelProbeOutput = URL(fileURLWithPath: arguments[flag + 1])
        }
        firstRun = arguments.contains("-MarginFirstRun")
        workspaces = arguments.indices.dropLast().filter { arguments[$0] == "-MarginWorkspace" }.map { URL(fileURLWithPath: arguments[$0 + 1], isDirectory: true) }
        showPanel = arguments.contains("-MarginShowPanel")
        showMarks = arguments.contains("-MarginShowMarks")
        withoutMarks = arguments.contains("-MarginWithoutMarks")
        if let flag = arguments.firstIndex(of: "-MarginAppearance"), arguments.indices.contains(flag + 1) {
            appearance = ["light": .aqua, "dark": .darkAqua][arguments[flag + 1]]
        }
        if let flag = arguments.firstIndex(of: "-MarginMode"), arguments.indices.contains(flag + 1) {
            mode = EditorMode(rawValue: arguments[flag + 1])
        }
        if let flag = arguments.firstIndex(of: "-MarginAgentSocket"), arguments.indices.contains(flag + 1) {
            agentSocket = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginFind"), arguments.indices.contains(flag + 1) {
            find = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginSearch"), arguments.indices.contains(flag + 1) {
            search = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginCommand"), arguments.indices.contains(flag + 1) {
            command = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginCaret"), arguments.indices.contains(flag + 1) {
            caret = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginAIReply"), arguments.indices.contains(flag + 1) {
            aiReply = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginTranscribe"), arguments.indices.contains(flag + 1) {
            transcribe = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginUpdateOffer"), arguments.indices.contains(flag + 1) {
            updateOffer = arguments[flag + 1]
        }
        findByMeaning = arguments.contains("-MarginFindByMeaning")
        if let flag = arguments.firstIndex(of: "-MarginPanelWidth"), arguments.indices.contains(flag + 1) {
            panelWidth = Double(arguments[flag + 1])
        }
        if let flag = arguments.firstIndex(of: "-MarginLaunchProbe"), arguments.indices.contains(flag + 1) {
            launchProbeOutput = URL(fileURLWithPath: arguments[flag + 1])
        }
        if let flag = arguments.firstIndex(of: "-MarginOpenProbe"), arguments.indices.contains(flag + 1) {
            openProbeOutput = URL(fileURLWithPath: arguments[flag + 1])
        }
        if let flag = arguments.firstIndex(of: "-MarginOpen"), arguments.indices.contains(flag + 1) {
            openAtLaunch = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginWebPID"), arguments.indices.contains(flag + 1) {
            webProcessOutput = URL(fileURLWithPath: arguments[flag + 1])
        }
        if let flag = arguments.firstIndex(of: "-MarginDatabase"), arguments.indices.contains(flag + 1) {
            probeDatabase = arguments[flag + 1]
        }
        probeWrites = arguments.contains("-MarginDatabaseWrites")
        if let flag = arguments.firstIndex(of: "-MarginRunQuery"), arguments.indices.contains(flag + 1) {
            runQuery = arguments[flag + 1]
        }
        if let flag = arguments.firstIndex(of: "-MarginQueryLog"), arguments.indices.contains(flag + 1) {
            queryLog = URL(fileURLWithPath: arguments[flag + 1])
        }
    }
}

#endif

#if DEBUG
/// URLs that Debug builds accept so tests and tools can drive the panel without a click.
enum DebugCommand: Equatable, Sendable {
    case toggle
    /// Opens a note by its path relative to the notes root.
    case open(path: String)
    /// Opens Margin Help at a page of the guide, by its route, such as `schema-blocks/naming`.
    case help(slug: String?)

    init?(url: URL) {
        guard url.scheme == "margin" else { return nil }
        switch url.host() {
        case "toggle":
            self = .toggle
        case "help":
            let slug = url.path(percentEncoded: false).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            self = .help(slug: slug.isEmpty ? nil : slug)
        case "open":
            let query = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
            guard let path = query?.first(where: { $0.name == "path" })?.value, !path.isEmpty, !path.hasPrefix("/"),
                  !path.split(separator: "/").contains(where: { $0 == ".." || $0 == "." })
            else { return nil }
            self = .open(path: path)
        default:
            return nil
        }
    }
}
#endif
