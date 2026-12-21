import AppKit
import KeyboardShortcuts
import Observation
import SwiftUI

/// What the Settings window shows and does. Native code fills it and acts on its callbacks.
@MainActor @Observable final class SettingsModel {
    private(set) var shortcuts = ResolvedKeys(commands: [], conflicts: [], textSystem: [])
    private(set) var ai = AIChoice.off
    private(set) var claudeModel = ClaudeModel.opus
    /// The hosted provider's model and the ones Settings offers, from `/models` and the dated table (M41.15).
    private(set) var hostedModel = ""
    private(set) var hostedModels: [String] = []
    /// The model server on this Mac and its port (M41.18).
    private(set) var localServer = LocalServer.ollama
    private(set) var localPort = LocalServer.ollama.defaultPort
    /// The MCP servers a chat may call with Claude (M41.21).
    private(set) var mcpServers: [MCPServerConfig] = []
    private(set) var hasAIKey = false
    private(set) var semanticSearch = false
    /// Complete as I Type (M41.11).
    private(set) var complete = false
    /// What the chosen provider needs, or nil when it is ready.
    private(set) var aiSentence: String?
    @ObservationIgnored var onAIChange: (AIChoice) -> Void = { _ in }
    @ObservationIgnored var onClaudeModelChange: (ClaudeModel) -> Void = { _ in }
    @ObservationIgnored var onHostedModelChange: (String) -> Void = { _ in }
    @ObservationIgnored var onLocalServerChange: (LocalServer) -> Void = { _ in }
    @ObservationIgnored var onLocalPortChange: (Int) -> Void = { _ in }
    @ObservationIgnored var onServersChange: ([MCPServerConfig]) -> Void = { _ in }
    @ObservationIgnored var onSaveKey: (String) -> Void = { _ in }
    @ObservationIgnored var onRemoveKey: () -> Void = {}
    @ObservationIgnored var onShowAILog: () -> Void = {}
    @ObservationIgnored var onSemanticChange: (Bool) -> Void = { _ in }
    @ObservationIgnored var onCompleteChange: (Bool) -> Void = { _ in }
    private(set) var connections: [Connection] = []
    private(set) var databaseProblem: String?
    @ObservationIgnored var onSaveConnection: (ConnectionDraft) -> String? = { _ in nil }
    @ObservationIgnored var onRemoveConnection: (UUID) -> Void = { _ in }
    @ObservationIgnored var onTestConnection: (ConnectionDraft) async -> String = { _ in "" }
    @ObservationIgnored var onChooseDatabaseFile: () -> String? = { nil }
    /// Settings' Format Bar (M24.601): every button the selection popover can hold, in its order.
    private(set) var formatBar = FormatBar.defaults
    @ObservationIgnored var onFormatBarChange: ([FormatBarButton]) -> Void = { _ in }

    func show(formatBar bar: [FormatBarButton]) {
        formatBar = bar
    }

    func moveFormatButton(at index: Int, by step: Int) {
        changeFormatBar(FormatBar.moved(formatBar, at: index, by: step))
    }

    func setFormatButton(at index: Int, shown: Bool) {
        guard formatBar.indices.contains(index) else { return }
        var bar = formatBar
        bar[index].shown = shown
        changeFormatBar(bar)
    }

    func restoreFormatBar() {
        changeFormatBar(FormatBar.defaults)
    }

    private func changeFormatBar(_ bar: [FormatBarButton]) {
        formatBar = bar
        onFormatBarChange(bar)
    }

    /// Settings' Note menu (M24.602): the editor header's ⋯ menu in its order, with added commands.
    private(set) var noteMenu = NoteMenu.defaults
    @ObservationIgnored var onNoteMenuChange: ([NoteMenuItem]) -> Void = { _ in }

    func show(noteMenu menu: [NoteMenuItem]) {
        noteMenu = menu
    }

    func moveNoteMenuItem(at index: Int, by step: Int) {
        changeNoteMenu(NoteMenu.moved(noteMenu, at: index, by: step))
    }

    func setNoteMenuItem(at index: Int, shown: Bool) {
        guard noteMenu.indices.contains(index) else { return }
        var menu = noteMenu
        menu[index].shown = shown
        changeNoteMenu(menu)
    }

    func addNoteMenuCommand(_ id: String) {
        changeNoteMenu(NoteMenu.added(noteMenu, id))
    }

    func removeNoteMenuItem(at index: Int) {
        changeNoteMenu(NoteMenu.removed(noteMenu, at: index))
    }

    func restoreNoteMenu() {
        changeNoteMenu(NoteMenu.defaults)
    }

    /// What Add Command… offers: each palette command the menu lacks whose title holds `filter`, by
    /// title. A key of the search field's own and a fixed key, such as Return in a list, run nothing alone.
    func commandsToAdd(matching filter: String) -> [ResolvedCommand] {
        shortcuts.commands
            .filter { command in command.place != .search && command.fixed != true && !noteMenu.contains { $0.id == command.id } }
            .filter { filter.isEmpty || $0.title.localizedCaseInsensitiveContains(filter) }
            .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    private func changeNoteMenu(_ menu: [NoteMenuItem]) {
        noteMenu = menu
        onNoteMenuChange(menu)
    }

    private(set) var plugins: [PluginListing] = []
    private(set) var pluginsOn: Set<String> = []
    private(set) var pluginProblem: String?
    @ObservationIgnored var onSetPlugin: (String, Bool) -> Void = { _, _ in }

    func show(plugins list: [PluginListing], on: Set<String>, problem: String?) {
        plugins = list
        pluginsOn = on
        pluginProblem = problem
    }

    func setPlugin(_ name: String, on: Bool) {
        onSetPlugin(name, on)
    }

    func show(connections list: [Connection], problem: String?) {
        connections = list
        databaseProblem = problem
    }

    func saveConnection(_ draft: ConnectionDraft) -> String? {
        onSaveConnection(draft)
    }

    /// Asks before a connection and its password go.
    @ObservationIgnored var onConfirmRemove: (String) async -> Bool = { _ in true }

    /// A connection takes its password with it, so Remove asks first (M27-P3-9).
    func removeConnection(_ id: UUID) async {
        guard let name = connections.first(where: { $0.id == id })?.name, await onConfirmRemove(name) else { return }
        onRemoveConnection(id)
    }

    func testConnection(_ draft: ConnectionDraft) async -> String {
        await onTestConnection(draft)
    }

    func chooseDatabaseFile() -> String? {
        onChooseDatabaseFile()
    }

    private(set) var agentsOn = false
    private(set) var agentProblem: String?
    private(set) var agentEvents: [AgentEvent] = []
    @ObservationIgnored var helperPath = ""
    @ObservationIgnored var onAgentsChange: (Bool) -> Void = { _ in }
    @ObservationIgnored var onCopySetup: (String) -> Void = { _ in }

    var recentAgentEvents: [AgentEvent] { Array(agentEvents.suffix(5).reversed()) }

    func show(agents on: Bool, problem: String?) {
        agentsOn = on
        agentProblem = problem
    }

    func show(agentEvents events: [AgentEvent]) {
        agentEvents = events
    }

    func setAgents(_ on: Bool) {
        agentsOn = on
        onAgentsChange(on)
    }

    func copySetup(_ setup: AgentSetup) {
        onCopySetup(setup.text(helper: helperPath))
    }

    func show(semanticSearch on: Bool) {
        semanticSearch = on
    }

    func setSemanticSearch(_ on: Bool) {
        semanticSearch = on
        onSemanticChange(on)
    }

    func show(complete on: Bool) {
        complete = on
    }

    func setComplete(_ on: Bool) {
        complete = on
        onCompleteChange(on)
    }

    func showAILog() {
        onShowAILog()
    }

    func show(ai choice: AIChoice, model: ClaudeModel, hostedModel: String = "", hostedModels: [String] = [], hasKey: Bool, sentence: String?) {
        ai = choice
        claudeModel = model
        self.hostedModel = hostedModel
        self.hostedModels = hostedModels
        hasAIKey = hasKey
        aiSentence = sentence
    }

    func setAI(_ choice: AIChoice) {
        ai = choice
        onAIChange(choice)
    }

    func setClaudeModel(_ model: ClaudeModel) {
        claudeModel = model
        onClaudeModelChange(model)
    }

    func setHostedModel(_ model: String) {
        hostedModel = model
        onHostedModelChange(model)
    }

    func show(servers: [MCPServerConfig]) {
        mcpServers = servers
    }

    /// A server needs a name and a command, and a name another server has is taken.
    func addServer(name: String, command: String) {
        let name = name.trimmingCharacters(in: .whitespaces)
        let command = command.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty, !command.isEmpty, !mcpServers.contains(where: { $0.name == name }) else { return }
        mcpServers.append(MCPServerConfig(name: name, command: command))
        onServersChange(mcpServers)
    }

    func removeServer(named name: String) {
        mcpServers.removeAll { $0.name == name }
        onServersChange(mcpServers)
    }

    func show(localServer server: LocalServer, port: Int) {
        localServer = server
        localPort = port
    }

    func setLocalServer(_ server: LocalServer) {
        localServer = server
        onLocalServerChange(server)
    }

    /// A port outside 1 to 65535 is no port, so the field keeps the one it had.
    func setLocalPort(_ port: Int) {
        guard (1...65535).contains(port) else { return }
        localPort = port
        onLocalPortChange(port)
    }

    /// Hands the key straight to native, so this model never holds it.
    func saveKey(_ key: String) {
        onSaveKey(key)
    }

    func removeKey() {
        onRemoveKey()
    }

    @ObservationIgnored var onShortcutChange: (String, KeyBindingsFile.Change) -> Void = { _, _ in }
    @ObservationIgnored var onResetShortcuts: () -> Void = {}

    func changeShortcut(_ id: String, _ change: KeyBindingsFile.Change) {
        onShortcutChange(id, change)
    }

    func resetShortcuts() {
        onResetShortcuts()
    }

    /// The commands a user can rebind, by group in the page's order. `query` ignores case and diacritics.
    func shortcutGroups(matching query: String) -> [(name: String, commands: [ResolvedCommand])] {
        let wanted = query.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil).trimmingCharacters(in: .whitespaces)
        var groups: [(name: String, commands: [ResolvedCommand])] = []
        for command in shortcuts.commands where command.fixed != true {
            let title = command.title.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
            guard wanted.isEmpty || title.contains(wanted) else { continue }
            if let at = groups.firstIndex(where: { $0.name == command.group }) {
                groups[at].commands.append(command)
            } else {
                groups.append((command.group, [command]))
            }
        }
        return groups
    }

    /// One sentence for each key that does not do what the pane shows.
    var shortcutWarnings: [String] {
        let title = { [shortcuts] (id: String) in shortcuts.commands.first { $0.id == id }?.title ?? id }
        let conflicts = shortcuts.conflicts.map { conflict -> String in
            let titles = conflict.ids.map(title)
            guard titles.count > 2, let last = titles.last else { return "\(conflict.chord.label) is on both \(titles.joined(separator: " and "))." }
            return "\(conflict.chord.label) is on \(titles.dropLast().joined(separator: ", ")) and \(last)."
        }
        return conflicts + shortcuts.textSystem.map { "macOS keeps \($0.chord.label) in the editor, so it does not run \(title($0.id))." }
    }
    /// Why keybindings.json is not in use.
    private(set) var shortcutsProblem: String?
    /// The notes folder, nil before the first run picks one.
    var folder: URL?
    /// Why the folder just chosen cannot be used.
    var folderProblem: String?
    @ObservationIgnored var chooseFolder: () -> Void = {}
    /// Opens a folder in Finder. Tests replace it.
    @ObservationIgnored var openInFinder: (URL) -> Void = { NSWorkspace.shared.open($0) }

    /// Show in Finder, beside Choose….
    func showFolder() {
        if let folder { openInFinder(folder) }
    }
    /// The panel's global shortcut. Change it through `setHotkey`, which tells native.
    private(set) var hotkey: KeyboardShortcuts.Shortcut?
    @ObservationIgnored var onHotkeyChange: (KeyboardShortcuts.Shortcut?) -> Void = { _ in }

    func setHotkey(_ shortcut: KeyboardShortcuts.Shortcut?) {
        hotkey = shortcut
        onHotkeyChange(shortcut)
    }

    /// The editor settings the window shows. Change them through `change`, which tells native.
    private(set) var editor = AppSettings(defaults: MemorySettings()).editor
    @ObservationIgnored var onEditorChange: (AppSettings.EditorSetting) -> Void = { _ in }

    func change(_ setting: AppSettings.EditorSetting) {
        switch setting {
        case .profile(let profile): editor.profile = profile
        case .fontFamily(let family): editor.fontFamily = family
        case .fontSize(let size): editor.fontSize = size
        case .maxLineWidth(let width): editor.maxLineWidth = width
        case .lineNumbers(let on): editor.lineNumbers = on
        case .calcNotation(let on): editor.calcNotation = on
        case .calcPlaces(let places): editor.calcPlaces = places
        case .spellCheck(let on): editor.spellCheck = on
        case .remoteImages(let on): editor.remoteImages = on
        case .hideSyntax(let on): editor.hideSyntax = on
        case .editWithoutMarks(let on): editor.editWithoutMarks = on
        case .focusMode(let on): editor.focusMode = on
        case .typewriter(let on): editor.typewriter = on
        // The window shows the value native will keep, inside its limits, and tells native that one.
        case .lineHeight(let height):
            editor.lineHeight = AppSettings.spacing(height, in: AppSettings.lineHeights)
            return onEditorChange(.lineHeight(editor.lineHeight))
        case .paragraphSpacing(let space):
            editor.paragraphSpacing = AppSettings.spacing(space, in: AppSettings.paragraphSpacings)
            return onEditorChange(.paragraphSpacing(editor.paragraphSpacing))
        case .sqlDialect(let dialect): editor.sqlDialect = dialect
        case .textDirection(let direction): editor.textDirection = direction
        case .theme(let theme): editor.theme = theme
        }
        onEditorChange(setting)
    }

    /// The file settings the window shows. Change them through `change`, which tells native.
    private(set) var attachmentsFolder = "attachments"
    private(set) var extraExtensions: Set<String> = []
    /// Why the attachments folder name just typed cannot be used.
    var attachmentsProblem: String?
    /// What the attachments field holds while it is typed in.
    var attachmentsDraft = ""
    @ObservationIgnored var onFileChange: (AppSettings.FileSetting) -> Void = { _ in }
    /// Whether the notes folder has a folder of this name at its top that holds notes.
    @ObservationIgnored var holdsNotes: (String) -> Bool = { _ in false }

    func change(_ setting: AppSettings.FileSetting) {
        switch setting {
        case .attachmentsFolder(let name):
            attachmentsFolder = name
            attachmentsDraft = name
        case .extraExtension(let ext, let on):
            if on { extraExtensions.insert(ext) } else { extraExtensions.remove(ext) }
        }
        onFileChange(setting)
    }

    /// Takes a typed attachments folder name, or says why it cannot be used.
    func submit(attachmentsFolder name: String) {
        guard let valid = AttachmentsFolder.validated(name) else {
            attachmentsProblem = AttachmentsFolder.problem
            return
        }
        // The list leaves out what is in the attachments folder, so a folder of notes by that name would go from it (M8-P2-2).
        if valid.lowercased() != attachmentsFolder.lowercased(), holdsNotes(valid) {
            attachmentsProblem = "\(valid) holds notes, which the list would hide. Pick another name."
            return
        }
        attachmentsProblem = nil
        if valid != attachmentsFolder { change(.attachmentsFolder(valid)) }
    }

    /// Settings' Theme with the folder's own themes after Margin's (M24.371).
    private(set) var ownThemes: [String] = []
    private(set) var ownTheme: String?
    @ObservationIgnored var onOwnThemeChange: (String?) -> Void = { _ in }

    /// Margin's themes, then the folder's, then a chosen one the folder no longer has, so the picker
    /// never shows a choice it does not hold.
    var themeChoices: [ThemeChoice] {
        var names = ownThemes
        if let ownTheme, !names.contains(ownTheme) { names.append(ownTheme) }
        return Theme.allCases.map(ThemeChoice.builtIn) + names.map(ThemeChoice.own)
    }

    var themeChoice: ThemeChoice { ownTheme.map(ThemeChoice.own) ?? .builtIn(editor.theme) }

    /// A folder theme takes the built-in one's place. Picking a built-in one clears it.
    func setThemeChoice(_ choice: ThemeChoice) {
        switch choice {
        case .own(let name):
            guard name != ownTheme else { return }
            ownTheme = name
            onOwnThemeChange(name)
        case .builtIn(let theme):
            if ownTheme != nil {
                ownTheme = nil
                onOwnThemeChange(nil)
            }
            if theme != editor.theme { change(.theme(theme)) }
        }
    }

    /// Fills the picker without telling native.
    func show(ownThemes names: [String], chosen: String?) {
        ownThemes = names
        ownTheme = chosen
    }

    /// The header and footer on each PDF page (M24.33).
    private(set) var pdfHeader = ""
    private(set) var pdfFooter = ""
    @ObservationIgnored var onPageMarksChange: (_ header: String, _ footer: String) -> Void = { _, _ in }

    func submit(pdfHeader header: String) {
        guard header != pdfHeader else { return }
        pdfHeader = header
        onPageMarksChange(pdfHeader, pdfFooter)
    }

    func submit(pdfFooter footer: String) {
        guard footer != pdfFooter else { return }
        pdfFooter = footer
        onPageMarksChange(pdfHeader, pdfFooter)
    }

    /// The export templates the folder offers and the one every export uses (M24.332).
    private(set) var templates: [String] = []
    private(set) var pdfTemplate = ExportTemplates.standard
    @ObservationIgnored var onPDFTemplateChange: (String) -> Void = { _ in }

    func setPDFTemplate(_ name: String) {
        guard name != pdfTemplate else { return }
        pdfTemplate = name
        onPDFTemplateChange(name)
    }

    /// Fills the picker without telling native. A chosen template the folder no longer has stays
    /// listed, so the picker never shows a choice it does not hold.
    func show(templates names: [String], chosen: String) {
        templates = names.contains(chosen) ? names : names + [chosen]
        pdfTemplate = chosen
    }

    /// Start PDFs with a cover page (M24.331).
    private(set) var pdfCover = false
    @ObservationIgnored var onPDFCoverChange: (Bool) -> Void = { _ in }

    func setPDFCover(_ on: Bool) {
        guard on != pdfCover else { return }
        pdfCover = on
        onPDFCoverChange(on)
    }

    func show(pdfCover on: Bool) {
        pdfCover = on
    }

    /// Fills the header and footer without telling native.
    func show(pdfHeader header: String, footer: String) {
        pdfHeader = header
        pdfFooter = footer
    }

    /// Fills the file settings without telling native.
    /// Settings opens on the saved name, so a refused name and its sentence go with the window (M8-P3-1).
    func show(attachmentsFolder: String, extraExtensions: Set<String>) {
        self.attachmentsFolder = attachmentsFolder
        self.extraExtensions = extraExtensions
        attachmentsDraft = attachmentsFolder
        attachmentsProblem = nil
    }

    /// Fills the editor settings without telling native.
    func show(editor settings: EditorSettings) {
        editor = settings
    }

    /// Whether Margin opens at login. Change it through `setLaunchAtLogin`, which tells native.
    private(set) var launchAtLogin = false
    /// Why launch at login could not change.
    var launchAtLoginProblem: String?
    /// Why the panel's hotkey was refused, when a workspace has it (M34.4).
    var hotkeyProblem: String?
    @ObservationIgnored var onLaunchAtLoginChange: (Bool) -> Void = { _ in }

    func setLaunchAtLogin(_ on: Bool) {
        launchAtLogin = on
        onLaunchAtLoginChange(on)
    }

    func show(shortcuts keys: ResolvedKeys, problem: String?) {
        shortcuts = keys
        shortcutsProblem = problem
    }

    func show(launchAtLogin on: Bool) {
        launchAtLogin = on
    }

    /// Whether Sparkle checks for an update once a day (M39.8). Change it through `setChecksDaily`.
    private(set) var checksDaily = true
    @ObservationIgnored var onChecksDailyChange: (Bool) -> Void = { _ in }

    func setChecksDaily(_ on: Bool) {
        checksDaily = on
        onChecksDailyChange(on)
    }

    func show(checksDaily on: Bool) {
        checksDaily = on
    }

    /// Whether Margin shows in the Dock as well as the menu bar (M39.6). Change it through `setShowInDock`.
    private(set) var showInDock = true
    @ObservationIgnored var onShowInDockChange: (Bool) -> Void = { _ in }

    func setShowInDock(_ on: Bool) {
        showInDock = on
        onShowInDockChange(on)
    }

    func show(showInDock on: Bool) {
        showInDock = on
    }

    /// Fills the shortcut from settings without telling native.
    func show(hotkey shortcut: KeyboardShortcuts.Shortcut?) {
        hotkey = shortcut
    }

    /// The definitions note's path in the notes folder, nil when none is picked (M14.13).
    private(set) var calcDefinitions: String?
    /// Why the note just chosen cannot be the definitions note.
    private(set) var definitionsProblem: String?
    @ObservationIgnored var chooseDefinitions: () -> Void = {}
    @ObservationIgnored var onClearDefinitions: () -> Void = {}

    var definitionsLabel: String { calcDefinitions ?? "None" }

    func show(calcDefinitions path: String?, problem: String?) {
        calcDefinitions = path
        definitionsProblem = problem
    }

    func clearDefinitions() {
        calcDefinitions = nil
        definitionsProblem = nil
        onClearDefinitions()
    }

    /// The notes folders chosen so far (M34.2), newest first.
    private(set) var workspaces: [WorkspaceRow] = []
    @ObservationIgnored var onRenameWorkspace: (String, String) -> Void = { _, _ in }
    @ObservationIgnored var onRemoveWorkspace: (String) -> Void = { _ in }
    /// The open workspace's repositories (M36.4), and why the last one was not added.
    private(set) var repositories: [Repository] = []
    private(set) var repositoryProblem: String?
    @ObservationIgnored var onAddRepository: () -> Void = {}
    @ObservationIgnored var onRemoveRepository: (String) -> Void = { _ in }

    func show(repositories list: [Repository], problem: String?) {
        repositories = list
        repositoryProblem = problem
    }

    func addRepository() {
        onAddRepository()
    }

    func removeRepository(_ name: String) {
        onRemoveRepository(name)
    }

    /// Why the last workspace hotkey was refused (M34.4).
    private(set) var workspaceHotkeyProblem: String?
    @ObservationIgnored var onWorkspaceHotkeyChange: (String, KeyboardShortcuts.Shortcut?) -> String? = { _, _ in nil }

    func setWorkspaceHotkey(_ shortcut: KeyboardShortcuts.Shortcut?, for path: String) {
        workspaceHotkeyProblem = onWorkspaceHotkeyChange(path, shortcut)
    }

    func show(workspaces rows: [WorkspaceRow]) {
        workspaces = rows
    }

    func renameWorkspace(_ path: String, to name: String) {
        onRenameWorkspace(path, name)
    }

    func removeWorkspace(_ path: String) {
        onRemoveWorkspace(path)
    }

    /// The line under a workspace's name: its path with the home folder as ~, after Open now for the
    /// open one, which keeps its Remove off, and Missing for one that is gone.
    func workspaceDetail(_ row: WorkspaceRow) -> String {
        let path = (row.path as NSString).abbreviatingWithTildeInPath
        if row.current { return "Open now · \(path)" }
        return row.missing ? "Missing · \(path)" : path
    }

    /// The folder's path with the home folder written as ~.
    var folderPath: String {
        folder.map { ($0.path as NSString).abbreviatingWithTildeInPath } ?? ""
    }
}

struct SettingsView: View {
    let model: SettingsModel

    static let flavors: [(profile: Profile, name: String)] = [
        (.all, "All"), (.commonmark, "CommonMark"), (.github, "GitHub"), (.obsidian, "Obsidian"), (.pandoc, "Pandoc"), (.multimarkdown, "MultiMarkdown"),
    ]

    /// A binding that reads one editor setting and sends each change through the model.
    private func setting<Value>(_ path: KeyPath<EditorSettings, Value>, _ make: @escaping (Value) -> AppSettings.EditorSetting) -> Binding<Value> {
        Binding(get: { model.editor[keyPath: path] }, set: { model.change(make($0)) })
    }

    private enum Pane: String, CaseIterable { case general = "General", shortcuts = "Shortcuts", menus = "Menus", ai = "AI", agents = "Agents", databases = "Databases", plugins = "Plugins" }
    @State private var pane = Pane.general

    var body: some View {
        VStack(spacing: 0) {
            Picker("Settings pane", selection: $pane) {
                ForEach(Pane.allCases, id: \.self) { Text($0.rawValue).tag($0) }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .fixedSize()
            .padding(.top, 12)
            .accessibilityIdentifier("SettingsPane")
            switch pane {
            case .general: general.frame(height: 560)
            case .shortcuts: ShortcutsPane(model: model)
            case .menus: MenusPane(model: model)
            case .ai: AIPane(model: model)
            case .agents: AgentsPane(model: model)
            case .databases: DatabasesPane(model: model)
            case .plugins: PluginsPane(model: model)
            }
        }
        .tint(Color(nsColor: .labelColor))
        .focusEffectDisabled()
        .frame(width: 640)
        .fixedSize(horizontal: false, vertical: true)
    }

    private var general: some View {
        Form {
            Section {
                LabeledContent("Notes folder") {
                    HStack {
                        Text(model.folderPath.isEmpty ? "None chosen" : model.folderPath)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .textSelection(.enabled)
                            .accessibilityIdentifier("NotesFolderPath")
                        Button("Choose…") { model.chooseFolder() }
                            .accessibilityIdentifier("ChooseNotesFolder")
                        Button("Show in Finder") { model.showFolder() }
                            .disabled(model.folder == nil)
                            .accessibilityIdentifier("ShowNotesFolder")
                    }
                }
                if let problem = model.folderProblem {
                    Label(problem, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.primary)
                        .accessibilityIdentifier("FolderProblem")
                }
            }
            if !model.workspaces.isEmpty { WorkspacesSection(model: model) }
            if model.folder != nil { RepositoriesSection(model: model) }
            Section("Editor") {
                Picker("Default flavor", selection: setting(\.profile, { .profile($0) })) {
                    ForEach(Self.flavors, id: \.profile) { Text($0.name).tag($0.profile) }
                }
                .accessibilityIdentifier("DefaultFlavor")
                Picker("Text direction", selection: setting(\.textDirection, { .textDirection($0) })) {
                    ForEach(TextDirection.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .accessibilityIdentifier("TextDirection")
                Picker("Theme", selection: Binding(get: { model.themeChoice }, set: { model.setThemeChoice($0) })) {
                    ForEach(model.themeChoices, id: \.self) { Text($0.title).tag($0) }
                }
                .accessibilityIdentifier("Theme")
                Picker("Default SQL dialect", selection: setting(\.sqlDialect, { .sqlDialect($0) })) {
                    ForEach(SQLDialect.allCases, id: \.self) { Text($0.title).tag($0) }
                }
                .accessibilityIdentifier("DefaultSQLDialect")
                Picker("Font", selection: setting(\.fontFamily, { .fontFamily($0) })) {
                    Text("System").tag(FontFamily.system)
                    Text("Monospaced").tag(FontFamily.monospaced)
                    Text("Serif").tag(FontFamily.serif)
                }
                .accessibilityIdentifier("FontFamily")
                Stepper(value: setting(\.fontSize, { .fontSize($0) }), in: AppModel.fontSizes, step: 1) {
                    LabeledContent("Font size", value: "\(Int(model.editor.fontSize)) pt")
                }
                .accessibilityIdentifier("FontSize")
                Toggle("Limit line width", isOn: Binding(get: { model.editor.maxLineWidth != nil }, set: { model.change(.maxLineWidth($0 ? 72 : nil)) }))
                    .accessibilityIdentifier("LimitLineWidth")
                if let width = model.editor.maxLineWidth {
                    Stepper(value: Binding(get: { width }, set: { model.change(.maxLineWidth($0)) }), in: 40...200, step: 4) {
                        LabeledContent("Line width", value: "\(width) characters")
                    }
                    // VoiceOver reads the name and then the number it changes (M8-P3-7). SwiftUI keeps
                    // the stepper's own number as its value, so the unit goes in the name.
                    .accessibilityLabel("Line width in characters")
                    .accessibilityIdentifier("LineWidth")
                }
                Stepper(value: Binding(get: { model.editor.lineHeight }, set: { model.change(.lineHeight($0)) }), in: AppSettings.lineHeights, step: 0.1) {
                    LabeledContent("Line height", value: model.editor.lineHeight.formatted(.number.precision(.fractionLength(0...2))))
                }
                .accessibilityIdentifier("LineHeight")
                Stepper(value: Binding(get: { model.editor.paragraphSpacing }, set: { model.change(.paragraphSpacing($0)) }), in: AppSettings.paragraphSpacings, step: 0.25) {
                    LabeledContent("Paragraph spacing", value: model.editor.paragraphSpacing.formatted(.number.precision(.fractionLength(0...2))))
                }
                .accessibilityIdentifier("ParagraphSpacing")
                Toggle("Show line numbers", isOn: setting(\.lineNumbers, { .lineNumbers($0) }))
                    .accessibilityIdentifier("LineNumbers")
                Toggle("Check spelling", isOn: setting(\.spellCheck, { .spellCheck($0) }))
                    .accessibilityIdentifier("SpellCheck")
                Toggle("Hide Markdown syntax away from the caret", isOn: setting(\.hideSyntax, { .hideSyntax($0) }))
                    .accessibilityIdentifier("HideSyntax")
                Toggle("Hide it on the caret's line too", isOn: setting(\.editWithoutMarks, { .editWithoutMarks($0) }))
                    .disabled(!model.editor.hideSyntax)
                    .accessibilityIdentifier("EditWithoutMarks")
                Toggle("Focus Mode dims all but the caret's paragraph", isOn: setting(\.focusMode, { .focusMode($0) }))
                    .accessibilityIdentifier("FocusMode")
                Toggle("Typewriter scrolling keeps the caret's line mid-screen", isOn: setting(\.typewriter, { .typewriter($0) }))
                    .accessibilityIdentifier("Typewriter")
                Toggle("Load remote images in the preview", isOn: setting(\.remoteImages, { .remoteImages($0) }))
                    .accessibilityIdentifier("RemoteImages")
            }
            Section("Math") {
                Toggle("Show large answers as 1.5M", isOn: setting(\.calcNotation, { .calcNotation($0) }))
                    .accessibilityIdentifier("CalcNotation")
                Picker("Decimal places", selection: Binding(get: { model.editor.calcPlaces ?? -1 }, set: { model.change(.calcPlaces($0 < 0 ? nil : $0)) })) {
                    Text("Automatic").tag(-1)
                    ForEach(0...10, id: \.self) { Text("\($0)").tag($0) }
                }
                .accessibilityIdentifier("CalcPlaces")
                LabeledContent("Definitions note") {
                    HStack {
                        Text(model.definitionsLabel)
                            .lineLimit(1)
                            .truncationMode(.middle)
                            .accessibilityIdentifier("DefinitionsNote")
                        Button("Choose…") { model.chooseDefinitions() }
                            .disabled(model.folder == nil)
                            .accessibilityIdentifier("ChooseDefinitionsNote")
                        Button("Clear") { model.clearDefinitions() }
                            .disabled(model.calcDefinitions == nil)
                            .accessibilityIdentifier("ClearDefinitionsNote")
                    }
                }
                if let problem = model.definitionsProblem {
                    Label(problem, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.primary)
                        .accessibilityIdentifier("DefinitionsProblem")
                }
            }
            Section("Files") {
                AttachmentsField(model: model)
                if let problem = model.attachmentsProblem {
                    Label(problem, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.primary)
                        .accessibilityIdentifier("AttachmentsProblem")
                }
                LabeledContent("Also list") {
                    HStack {
                        ForEach(AppSettings.extraExtensionChoices, id: \.self) { ext in
                            Toggle(".\(ext)", isOn: Binding(get: { model.extraExtensions.contains(ext) }, set: { model.change(.extraExtension(ext, $0)) }))
                                .toggleStyle(.checkbox)
                                .accessibilityIdentifier("Extension-\(ext)")
                        }
                    }
                }
            }
            Section {
                Picker("Template", selection: Binding(get: { model.pdfTemplate }, set: { model.setPDFTemplate($0) })) {
                    ForEach(model.templates, id: \.self) { Text($0).tag($0) }
                }
                .accessibilityIdentifier("PDFTemplate")
                PageMarkField(label: "Header", text: model.pdfHeader, prompt: "${title}", identifier: "PDFHeader") { model.submit(pdfHeader: $0) }
                PageMarkField(label: "Footer", text: model.pdfFooter, prompt: "${pageNo} / ${pageCount}", identifier: "PDFFooter") { model.submit(pdfFooter: $0) }
                Toggle("Start PDFs with a cover page", isOn: Binding(get: { model.pdfCover }, set: { model.setPDFCover($0) }))
                    .accessibilityIdentifier("PDFCover")
            } header: {
                Text("Export and print")
            } footer: {
                Text("A template is a .css file in the notes folder's .margin/export. In the header and footer, ${title}, ${author}, ${today}, ${pageNo} and ${pageCount} fill in, and so does any other property by its name. A note's template, header, footer and cover properties take their place.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Section {
                LabeledContent("Show or hide Margin") {
                    KeyboardShortcuts.Recorder(shortcut: Binding(get: { model.hotkey }, set: { model.setHotkey($0) }))
                        .accessibilityLabel("Show or hide Margin")
                        .accessibilityIdentifier("HotkeyRecorder")
                }
                Toggle("Launch at login", isOn: Binding(get: { model.launchAtLogin }, set: { model.setLaunchAtLogin($0) }))
                    .accessibilityIdentifier("LaunchAtLogin")
                Toggle("Show Margin in the Dock", isOn: Binding(get: { model.showInDock }, set: { model.setShowInDock($0) }))
                    .accessibilityIdentifier("ShowInDock")
                Toggle("Check for updates once a day", isOn: Binding(get: { model.checksDaily }, set: { model.setChecksDaily($0) }))
                    .accessibilityIdentifier("ChecksDaily")
                if let problem = model.hotkeyProblem {
                    Label(problem, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.primary)
                        .accessibilityIdentifier("HotkeyProblem")
                }
                if let problem = model.launchAtLoginProblem {
                    Label(problem, systemImage: "exclamationmark.triangle")
                        .foregroundStyle(.primary)
                        .accessibilityIdentifier("LaunchAtLoginProblem")
                }
            }
        }
        .formStyle(.grouped)
    }
}

/// M36.4: the open workspace's repositories, which Margin reads and never writes.
private struct RepositoriesSection: View {
    let model: SettingsModel

    var body: some View {
        Section {
            ForEach(model.repositories, id: \.name) { repository in
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(repository.name)
                            .lineLimit(1)
                        Text((repository.path as NSString).abbreviatingWithTildeInPath)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                    Spacer(minLength: 8)
                    Button("Remove") { model.removeRepository(repository.name) }
                        .accessibilityIdentifier("RemoveRepository")
                }
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("Repository-\(repository.name)")
            }
            Button("Add Repository…") { model.addRepository() }
                .accessibilityIdentifier("AddRepository")
            if let problem = model.repositoryProblem {
                Label(problem, systemImage: "exclamationmark.triangle")
                    .foregroundStyle(.primary)
                    .accessibilityIdentifier("RepositoryProblem")
            }
        } header: {
            Text("Repositories")
        } footer: {
            Text("Margin reads these folders for repo: links and snippets in this workspace, and never writes to them.")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }
}

/// M34.2: each folder chosen as the notes folder, with Rename and Remove. The open one shows a
/// checkmark and cannot be removed.
private struct WorkspacesSection: View {
    let model: SettingsModel
    @State private var renaming: WorkspaceRow?
    @State private var draft = ""

    var body: some View {
        Section("Workspaces") {
            ForEach(model.workspaces, id: \.path) { row in
                HStack(spacing: 8) {
                    Image(systemName: "checkmark")
                        .font(.caption.weight(.semibold))
                        .opacity(row.current ? 1 : 0)
                        .accessibilityHidden(!row.current)
                        .accessibilityLabel("Open now")
                    VStack(alignment: .leading, spacing: 2) {
                        Text(row.name)
                            .fontWeight(row.current ? .semibold : .regular)
                            .lineLimit(1)
                        Text(model.workspaceDetail(row))
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                    }
                    Spacer(minLength: 8)
                    Button("Rename…") {
                        draft = row.name
                        renaming = row
                    }
                    .accessibilityIdentifier("RenameWorkspace")
                    Button("Remove") { model.removeWorkspace(row.path) }
                        .disabled(row.current)
                        .accessibilityIdentifier("RemoveWorkspace")
                }
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("Workspace-\(row.name)")
            }
        }
        .alert("Rename Workspace", isPresented: Binding(get: { renaming != nil }, set: { if !$0 { renaming = nil } })) {
            TextField("Name", text: $draft)
            Button("Rename") {
                if let row = renaming { model.renameWorkspace(row.path, to: draft) }
            }
            .disabled(draft.trimmingCharacters(in: .whitespaces).isEmpty)
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Margin's menus show this name. The folder keeps its own.")
        }
    }
}

/// A PDF page's header or footer (M24.33), taken when the user presses Return or leaves the field.
private struct PageMarkField: View {
    let label: String
    let text: String
    let prompt: String
    let identifier: String
    let submit: (String) -> Void
    @State private var draft = ""
    @FocusState private var editing: Bool

    var body: some View {
        TextField(label, text: $draft, prompt: Text(prompt))
            .focused($editing)
            .onSubmit { submit(draft) }
            .onChange(of: editing) { _, now in if !now { submit(draft) } }
            .onAppear { draft = text }
            .onChange(of: text) { _, words in draft = words }
            .accessibilityIdentifier(identifier)
    }
}

/// The attachments folder name, taken when the user presses Return or leaves the field.
private struct AttachmentsField: View {
    @Bindable var model: SettingsModel
    @FocusState private var editing: Bool

    var body: some View {
        TextField("Attachments folder", text: $model.attachmentsDraft)
            .focused($editing)
            .onSubmit { model.submit(attachmentsFolder: model.attachmentsDraft) }
            .onChange(of: editing) { _, now in if !now { model.submit(attachmentsFolder: model.attachmentsDraft) } }
            .accessibilityIdentifier("AttachmentsFolder")
    }
}

/// A window whose views draw no focus ring. SwiftUI builds its switches, pop-ups and steppers on
/// AppKit views that keep the system's accent ring, and `.focusEffectDisabled()` does not reach them,
/// so each view loses its ring as it takes focus, by click or by Tab.
final class RinglessWindow: NSWindow {
    @discardableResult
    override func makeFirstResponder(_ responder: NSResponder?) -> Bool {
        (responder as? NSView)?.focusRingType = .none
        return super.makeFirstResponder(responder)
    }
}

/// The Settings window, opened with ⌘, and kept for the life of the app.
@MainActor final class SettingsWindow {
    let model: SettingsModel
    private(set) lazy var window: NSWindow = {
        let hosting = NSHostingController(rootView: SettingsView(model: model))
        hosting.view.setAccessibilityLabel("Settings")
        let window = RinglessWindow(contentViewController: hosting)
        window.title = "Settings"
        window.identifier = NSUserInterfaceItemIdentifier("Settings")
        window.styleMask = [.titled, .closable]
        window.center()
        return window
    }()

    init(model: SettingsModel) {
        self.model = model
    }

    func show() {
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }
}
