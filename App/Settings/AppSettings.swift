import Foundation
#if os(macOS)
import KeyboardShortcuts
#endif

/// Where settings live: UserDefaults for the app, memory for tests and runs with their own notes folder.
protocol SettingsStorage: AnyObject {
    func object(forKey key: String) -> Any?
    func string(forKey key: String) -> String?
    func set(_ value: Any?, forKey key: String)
}

extension UserDefaults: SettingsStorage {}

/// Settings kept only while the app runs.
final class MemorySettings: SettingsStorage {
    private var values: [String: Any] = [:]
    func object(forKey key: String) -> Any? { values[key] }
    func string(forKey key: String) -> String? { values[key] as? String }
    func set(_ value: Any?, forKey key: String) { values[key] = value }
}

/// Settings, each key spelled once, here.
@MainActor final class AppSettings {
    private let defaults: any SettingsStorage
    /// Kept in memory alone, as a test run's and a run with its own notes folder's are.
    var inMemory: Bool { defaults is MemorySettings }

    init(defaults: any SettingsStorage = UserDefaults.standard) {
        self.defaults = defaults
    }

    /// A run with its own notes folder, such as a test or make run, keeps its settings in memory,
    /// so it never changes the user's.
    static func forRun(isolated: Bool) -> AppSettings {
        AppSettings(defaults: isolated ? MemorySettings() : UserDefaults.standard)
    }

    /// One editor setting the user changed in Settings.
    enum EditorSetting: Equatable, Sendable {
        case profile(Profile), fontFamily(FontFamily), fontSize(Double), maxLineWidth(Int?), lineNumbers(Bool), spellCheck(Bool), remoteImages(Bool), hideSyntax(Bool), editWithoutMarks(Bool), focusMode(Bool), typewriter(Bool), lineHeight(Double), paragraphSpacing(Double), sqlDialect(SQLDialect), calcNotation(Bool), calcPlaces(Int?), textDirection(TextDirection), theme(Theme)
    }

    /// Every editor setting, as the page receives them.
    var editor: EditorSettings {
        EditorSettings(
            profile: defaultProfile, fontFamily: fontFamily, fontSize: fontSize, maxLineWidth: maxLineWidth, lineNumbers: lineNumbers, spellCheck: spellCheck,
            remoteImages: remoteImages, hideSyntax: hideSyntax, editWithoutMarks: editWithoutMarks, focusMode: focusMode, typewriter: typewriter, lineHeight: lineHeight, paragraphSpacing: paragraphSpacing, sqlDialect: sqlDialect, calcNotation: calcNotation, calcPlaces: calcPlaces, textDirection: textDirection, theme: theme
        )
    }

    func apply(_ setting: EditorSetting) {
        switch setting {
        case .profile(let profile): defaultProfile = profile
        case .fontFamily(let family): fontFamily = family
        case .fontSize(let size): fontSize = size
        case .maxLineWidth(let width): maxLineWidth = width
        case .lineNumbers(let on): lineNumbers = on
        case .calcNotation(let on): calcNotation = on
        case .calcPlaces(let places): calcPlaces = places
        case .spellCheck(let on): spellCheck = on
        case .remoteImages(let on): remoteImages = on
        case .hideSyntax(let on): hideSyntax = on
        case .editWithoutMarks(let on): editWithoutMarks = on
        case .focusMode(let on): focusMode = on
        case .typewriter(let on): typewriter = on
        case .lineHeight(let height): lineHeight = height
        case .paragraphSpacing(let space): paragraphSpacing = space
        case .sqlDialect(let dialect): sqlDialect = dialect
        case .textDirection(let direction): textDirection = direction
        case .theme(let theme): self.theme = theme
        }
    }

    /// One file setting the user changed in Settings. Each one rescans the notes folder.
    enum FileSetting: Equatable, Sendable {
        case attachmentsFolder(String), extraExtension(String, Bool)
    }

    /// The extensions Settings can add to `.md` and `.markdown`.
    static let extraExtensionChoices = ["mdx", "rmd", "qmd", "txt"]

    func apply(_ setting: FileSetting) {
        switch setting {
        case .attachmentsFolder(let name): attachmentsFolder = name
        case .extraExtension(let ext, let on):
            if on { extraExtensions.insert(ext) } else { extraExtensions.remove(ext) }
        }
    }

    /// Where pasted images go, at the top of the notes folder.
    var attachmentsFolder: String {
        get { defaults.string(forKey: "attachmentsFolder").flatMap(AttachmentsFolder.validated) ?? "attachments" }
        set { defaults.set(newValue, forKey: "attachmentsFolder") }
    }

    var extraExtensions: Set<String> {
        get { Set((defaults.object(forKey: "extraExtensions") as? [String] ?? []).filter(Self.extraExtensionChoices.contains)) }
        set { defaults.set(newValue.sorted(), forKey: "extraExtensions") }
    }

    /// The extensions Margin lists and indexes.
    /// `.base` files are bases, which Margin lists beside notes and draws (D30).
    var extensions: Set<String> { extraExtensions.union(["md", "markdown", "base"]) }

    /// Whether the first launch from /Applications already turned launch at login on.
    var loginItemDefaulted: Bool {
        get { defaults.object(forKey: "loginItemDefaulted") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "loginItemDefaulted") }
    }

    /// The flavor for notes whose front matter names none, All until the user picks another.
    var defaultProfile: Profile {
        get { defaults.string(forKey: "defaultProfile").flatMap(Profile.init(rawValue:)) ?? .all }
        set { defaults.set(newValue.rawValue, forKey: "defaultProfile") }
    }

    var fontFamily: FontFamily {
        get { defaults.string(forKey: "fontFamily").flatMap(FontFamily.init(rawValue:)) ?? .system }
        set { defaults.set(newValue.rawValue, forKey: "fontFamily") }
    }

    /// Characters per line, off until the user turns it on, so the text fills the editor at any panel size. Off is stored as 0.
    var maxLineWidth: Int? {
        get {
            guard let stored = defaults.object(forKey: "maxLineWidth") as? Int else { return nil }
            return stored > 0 ? stored : nil
        }
        set { defaults.set(newValue ?? 0, forKey: "maxLineWidth") }
    }

    var lineNumbers: Bool {
        get { defaults.object(forKey: "lineNumbers") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "lineNumbers") }
    }

    /// Off until the user chooses otherwise (SPEC "AI").
    /// Complete as I Type (M41.11), off until the user turns it on, and used only with On this Mac chosen.
    var completeAsYouType: Bool {
        get { defaults.object(forKey: "completeAsYouType") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "completeAsYouType") }
    }

    var aiChoice: AIChoice {
        get { (defaults.object(forKey: "aiChoice") as? String).flatMap(AIChoice.init(rawValue:)) ?? .off }
        set { defaults.set(newValue.rawValue, forKey: "aiChoice") }
    }

    /// The model server on this Mac, its port and its model (M41.18). Choosing a server drops a port
    /// set for the other, so the port is the new server's own until the user sets another.
    var localServer: LocalServer {
        get { (defaults.object(forKey: "localServer") as? String).flatMap(LocalServer.init(rawValue:)) ?? .ollama }
        set {
            if newValue != localServer { defaults.set(nil, forKey: "localPort") }
            defaults.set(newValue.rawValue, forKey: "localServer")
        }
    }

    var localPort: Int {
        get { defaults.object(forKey: "localPort") as? Int ?? localServer.defaultPort }
        set { defaults.set(newValue, forKey: "localPort") }
    }

    var localModel: String {
        get { defaults.object(forKey: "localModel") as? String ?? "" }
        set { defaults.set(newValue, forKey: "localModel") }
    }

    /// Whether a chat keeps to the small window of earlier turns: the on-device model's, and Local's,
    /// since Ollama reads 4,096 tokens unless set to read more (M41.F10).
    var windowsChat: Bool { aiChoice == .onDevice || aiChoice == .local }

    /// The model a run uses and what it costs, for the log: a hosted provider's from its dated
    /// table, a local server's at no cost, and nil for Claude and the on-device model.
    var runModel: (model: String, rates: AIRates)? {
        if let service = aiChoice.hosted { return service.priced(model(for: service)) }
        if aiChoice == .local { return (localModel, AIRates(input: 0, output: 0, cacheRead: 0, cacheWrite: 0)) }
        return nil
    }

    /// The MCP servers the user added, by name and command line (M41.21).
    var mcpServers: [MCPServerConfig] {
        get { (defaults.object(forKey: "mcpServers") as? Data).flatMap { try? JSONDecoder().decode([MCPServerConfig].self, from: $0) } ?? [] }
        set { defaults.set(try? JSONEncoder().encode(newValue), forKey: "mcpServers") }
    }

    /// A hosted provider's model for every run (M41.15), its default until the user picks another.
    func model(for service: HostedService) -> String {
        defaults.object(forKey: "\(service.rawValue)Model") as? String ?? service.defaultModel
    }

    func setModel(_ model: String, for service: HostedService) {
        defaults.set(model, forKey: "\(service.rawValue)Model")
    }

    var claudeModel: ClaudeModel {
        get { (defaults.object(forKey: "claudeModel") as? String).flatMap(ClaudeModel.init(rawValue:)) ?? .opus }
        set { defaults.set(newValue.rawValue, forKey: "claudeModel") }
    }

    var agentsEnabled: Bool {
        get { defaults.object(forKey: "agentsEnabled") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "agentsEnabled") }
    }

    var semanticSearch: Bool {
        get { defaults.object(forKey: "semanticSearch") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "semanticSearch") }
    }

    /// The limits of the line height, a multiple of the text size, and of the space under a
    /// paragraph, in text sizes (M17.3).
    static let lineHeights = 1.2...2.0
    static let paragraphSpacings = 0.0...1.5

    /// A spacing value inside its limits, to two decimal places, so a stepper's
    /// 1.7000000000000002 is kept, shown and sent as 1.7.
    static func spacing(_ value: Double, in limits: ClosedRange<Double>) -> Double {
        (min(max(value, limits.lowerBound), limits.upperBound) * 100).rounded() / 100
    }

    var lineHeight: Double {
        get { Self.spacing(defaults.object(forKey: "lineHeight") as? Double ?? 1.6, in: Self.lineHeights) }
        set { defaults.set(Self.spacing(newValue, in: Self.lineHeights), forKey: "lineHeight") }
    }

    var paragraphSpacing: Double {
        get { Self.spacing(defaults.object(forKey: "paragraphSpacing") as? Double ?? 0, in: Self.paragraphSpacings) }
        set { defaults.set(Self.spacing(newValue, in: Self.paragraphSpacings), forKey: "paragraphSpacing") }
    }

    /// Typewriter scrolling, off until the user turns it on, and kept through a relaunch (M17.2).
    var typewriter: Bool {
        get { defaults.object(forKey: "typewriter") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "typewriter") }
    }

    /// Margin in the Dock as well as the menu bar, on until the user turns it off (M39.6).
    var showInDock: Bool {
        get { defaults.object(forKey: "showInDock") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "showInDock") }
    }

    /// Focus Mode, off until the user turns it on, and kept through a relaunch (M17.1).
    var focusMode: Bool {
        get { defaults.object(forKey: "focusMode") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "focusMode") }
    }

    var hideSyntax: Bool {
        get { defaults.object(forKey: "hideSyntax") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "hideSyntax") }
    }

    /// Edit Without Marks, off until the user turns it on (M33.1).
    var editWithoutMarks: Bool {
        get { defaults.object(forKey: "editWithoutMarks") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "editWithoutMarks") }
    }

    /// Whether a large answer shows in notation, as 1.5M (M14.22).
    var calcNotation: Bool {
        get { defaults.object(forKey: "calcNotation") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "calcNotation") }
    }

    /// Decimal places for every answer, 0 to 10, nil for automatic (M14.22).
    var calcPlaces: Int? {
        get { (defaults.object(forKey: "calcPlaces") as? Int).map { min(max($0, 0), 10) } }
        set { defaults.set(newValue, forKey: "calcPlaces") }
    }

    /// The note whose variables, units and rates apply in every calc scope, by its path in the notes folder (M14.13).
    var calcDefinitions: String? {
        get { defaults.string(forKey: "calcDefinitions") }
        set { defaults.set(newValue, forKey: "calcDefinitions") }
    }

    /// The notes folder the definitions note was picked in, by `PinStore.key(for:)`, so another
    /// folder's note at the same path never applies (M14.F4).
    var calcDefinitionsFolder: String? {
        get { defaults.string(forKey: "calcDefinitionsFolder") }
        set { defaults.set(newValue, forKey: "calcDefinitionsFolder") }
    }

    var sqlDialect: SQLDialect {
        get { defaults.string(forKey: "sqlDialect").flatMap(SQLDialect.init(rawValue:)) ?? .postgresql17 }
        set { defaults.set(newValue.rawValue, forKey: "sqlDialect") }
    }

    var spellCheck: Bool {
        get { defaults.object(forKey: "spellCheck") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "spellCheck") }
    }

    /// The editor and preview text size in points, 14 until the user changes it.
    var fontSize: Double {
        get { defaults.object(forKey: "fontSize") as? Double ?? Self.defaultFontSize }
        set { defaults.set(newValue, forKey: "fontSize") }
    }

    /// Whether the preview and exports load images from the web. On until the user turns it off.
    var remoteImages: Bool {
        get { defaults.object(forKey: "remoteImages") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "remoteImages") }
    }

    /// The header and footer on each PDF page (M24.33).
    var pdfHeader: String {
        get { defaults.string(forKey: "pdfHeader") ?? "" }
        set { defaults.set(newValue, forKey: "pdfHeader") }
    }

    /// Whether every PDF opens with a cover page, unless its note says `cover: false` (M24.331).
    var pdfCover: Bool {
        get { defaults.object(forKey: "pdfCover") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "pdfCover") }
    }

    /// The export template every export uses unless its note names one (M24.332).
    var pdfTemplate: String {
        get { defaults.string(forKey: "pdfTemplate") ?? ExportTemplates.standard }
        set { defaults.set(newValue, forKey: "pdfTemplate") }
    }

    var pdfFooter: String {
        get { defaults.string(forKey: "pdfFooter") ?? "" }
        set { defaults.set(newValue, forKey: "pdfFooter") }
    }

    /// Whether the folder column shows beside the note list (M24.47).
    var foldersShown: Bool {
        get { defaults.object(forKey: "foldersShown") as? Bool ?? false }
        set { defaults.set(newValue, forKey: "foldersShown") }
    }

    /// Settings' Note menu (M24.602) as JSON, or the first menu when there is none or it does not read.
    var noteMenu: [NoteMenuItem] {
        get {
            guard let data = defaults.object(forKey: "noteMenu") as? Data, let kept = try? JSONDecoder().decode([NoteMenuItem].self, from: data) else { return NoteMenu.defaults }
            return NoteMenu.normalized(kept)
        }
        set { defaults.set(try? JSONEncoder().encode(newValue), forKey: "noteMenu") }
    }

    /// Settings' Format Bar (M24.601) as JSON, or the first bar when there is none or it does not read.
    var formatBar: [FormatBarButton] {
        get {
            guard let data = defaults.object(forKey: "formatBar") as? Data, let kept = try? JSONDecoder().decode([FormatBarButton].self, from: data) else { return FormatBar.defaults }
            return FormatBar.normalized(kept)
        }
        set { defaults.set(try? JSONEncoder().encode(newValue), forKey: "formatBar") }
    }

    /// The folder theme Settings names, which takes the built-in one's place (M24.371).
    var ownTheme: String? {
        get { defaults.string(forKey: "ownTheme") }
        set { defaults.set(newValue, forKey: "ownTheme") }
    }

    /// Settings' Theme (M24.37).
    var theme: Theme {
        get { defaults.string(forKey: "theme").flatMap(Theme.init(rawValue:)) ?? .standard }
        set { defaults.set(newValue.rawValue, forKey: "theme") }
    }

    /// Settings' Text direction (M24.351).
    var textDirection: TextDirection {
        get { defaults.string(forKey: "textDirection").flatMap(TextDirection.init(rawValue:)) ?? .auto }
        set { defaults.set(newValue.rawValue, forKey: "textDirection") }
    }

    /// The panel size the user last resized to, or nil before any resize.
    var panelSize: CGSize? {
        get {
            guard let width = defaults.object(forKey: "panelWidth") as? Double, let height = defaults.object(forKey: "panelHeight") as? Double else { return nil }
            return CGSize(width: width, height: height)
        }
        set {
            defaults.set(newValue.map { Double($0.width) }, forKey: "panelWidth")
            defaults.set(newValue.map { Double($0.height) }, forKey: "panelHeight")
        }
    }

    #if os(macOS)
    /// The global shortcut that toggles the panel, ⌃⌥N until the user changes it. Nil means off.
    var hotkey: KeyboardShortcuts.Shortcut? {
        get {
            switch defaults.object(forKey: "hotkey") {
            case nil: Self.defaultHotkey
            case let data as Data: (try? JSONDecoder().decode(KeyboardShortcuts.Shortcut.self, from: data)) ?? Self.defaultHotkey
            default: nil
            }
        }
        set {
            if let newValue, let data = try? JSONEncoder().encode(newValue) {
                defaults.set(data, forKey: "hotkey")
            } else {
                defaults.set(false, forKey: "hotkey")
            }
        }
    }

    static let defaultHotkey = KeyboardShortcuts.Shortcut(.n, modifiers: [.control, .option])
    #endif

    /// The editor's text size until the user changes it, the same on the Mac and the phone.
    static let defaultFontSize = 15.0

    var notesRootPath: String? {
        get { defaults.string(forKey: "notesRoot") }
        set { defaults.set(newValue, forKey: "notesRoot") }
    }
}
