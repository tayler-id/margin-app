import AppKit
import PDFKit
import OSLog

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    private let editor: EditorHost
    let panel: PanelController
    let list = NoteListController()
    let folderColumn = FolderColumn()
    private let model: AppModel
    private let settings: AppSettings
    /// Whether this run's settings are its own, in memory, so a test host never reads the user's (M8-P2-4).
    var settingsInMemory: Bool { settings.inMemory }
    private let ai: AIController
    /// Nil in an isolated run, whose runs go in no log.
    private let aiLogFile: URL?
    private let loginItem: any LoginItem
    private let databases: DatabaseController
    /// The panel probe's hook, so Debug and Release share one status item click handler.
    private var willToggleFromStatusItem: (() -> Void)?
    private lazy var hotkey = Hotkey { [weak self] in self?.panel.show() }
    /// Each workspace's hotkey, which brings the window forward in that workspace (M34.4).
    private lazy var workspaceHotkeys = WorkspaceHotkeys { [weak self] path in self?.switchWorkspace(to: path, showing: true) }
    let sleepGate = SystemSleepGate()
    private var statusItem: StatusItemController?
    private(set) var statusMenu: NSMenu?
    /// Fills the status item's Workspace submenu each time it opens (M34.3).
    private var workspaceFiller: WorkspaceMenu.Filler?
    /// Off in a test or an isolated run, so neither reaches Sparkle's feed (M39.8).
    private let checksForUpdates: Bool
    /// A test or an isolated run, which opens no window at launch (M40.5).
    private let isolated: Bool
    /// What this launch was, read from its Apple event, which the `login` log records too (M40.F3).
    private(set) var launch: LaunchEvent.Launch?
    private let settingsWindow = SettingsWindow(model: SettingsModel())
    private lazy var dock = DockPresence(settings: settings)
    let updates = Updates()
    private lazy var help = HelpWindow(webRoot: Bundle.main.resourceURL?.appendingPathComponent("Web") ?? Bundle.main.bundleURL)
    private let pluginSwitches: PluginSwitches
    private var firstRunView: FirstRunView?
    #if DEBUG || PERF_PROBES
    private let launchOptions = LaunchOptions(arguments: CommandLine.arguments)
    #endif
    #if PERF_PROBES
    private let panelProbe = PanelOpenProbe()
    #endif

    override init() {
        #if DEBUG || PERF_PROBES
        let isolated = Self.runsIsolated(arguments: CommandLine.arguments, environment: ProcessInfo.processInfo.environment)
        #else
        let isolated = false
        #endif
        let settings = AppSettings.forRun(isolated: isolated)
        self.settings = settings
        checksForUpdates = !isolated
        self.isolated = isolated
        // Isolated runs keep a key in memory, so a test never touches the user's Keychain.
        #if DEBUG || PERF_PROBES
        if let reply = LaunchOptions(arguments: CommandLine.arguments).aiReply, isolated {
            settings.aiChoice = .onDevice
            ai = AIController(settings: settings, keys: MemoryKeyStore(), makeOnDevice: { FakeProvider(events: [.text(reply), .finished(.done, nil)]) })
        } else {
            let hostedMemory = MemoryKeyStore()
            ai = isolated ? AIController(settings: settings, keys: MemoryKeyStore(), hostedKeys: { _ in hostedMemory }) : AIController(settings: settings, keys: KeychainStore())
        }
        #else
        ai = AIController(settings: settings, keys: KeychainStore())
        #endif
        aiLogFile = isolated ? nil : AILog.standardFile
        // Isolated runs keep connections and passwords in memory, as they do a key.
        databases = DatabaseController(store: ConnectionStore(file: isolated ? nil : ConnectionStore.standardFile, passwords: isolated ? MemoryPasswords() : KeychainPasswords()))
        #if DEBUG || PERF_PROBES
        if isolated, let path = launchOptions.probeDatabase {
            try? databases.store.add(Connection(id: UUID(), name: "probe", engine: .sqlite, host: "", port: nil, database: path, user: nil, environment: .development, allowWrites: launchOptions.probeWrites), password: nil)
        }
        loginItem = isolated ? MemoryLoginItem() : SystemLoginItem()
        #else
        loginItem = SystemLoginItem()
        #endif
        editor = EditorHost(webRoot: Bundle.main.resourceURL?.appendingPathComponent("Web") ?? Bundle.main.bundleURL, remoteImages: settings.remoteImages)
        panel = PanelController(editor: editor.container, list: list.view, folders: folderColumn.view)
        model = AppModel(editor: editor, settings: settings)
        // Isolated runs, tests among them, keep pins in memory and never touch the user's pins.json.
        model.pins = PinStore(file: isolated ? nil : PinStore.standardFile)
        pluginSwitches = PluginSwitches.forRun(isolated: isolated)
        model.layouts = LayoutStore(file: isolated ? nil : LayoutStore.standardFile)
        model.workspaces = WorkspaceStore(file: isolated ? nil : WorkspaceStore.standardFile)
        // An isolated run gets a file of its own, so the Shortcuts pane works in the e2e suite.
        model.bindingsFile = isolated ? FileManager.default.temporaryDirectory.appendingPathComponent("margin-\(getpid())/keybindings.json") : KeyBindingsFile.standardFile
        model.retrievalFolder = isolated ? FileManager.default.temporaryDirectory.appendingPathComponent("margin-\(getpid())/Retrieval") : URL.applicationSupportDirectory.appendingPathComponent("Margin/Retrieval")
        #if DEBUG || PERF_PROBES
        if isolated {
            let chosen = LaunchOptions(arguments: CommandLine.arguments).agentSocket
            model.agentSocket = Self.isolatedAgentSocket(chosen: chosen)
            if chosen != nil { settings.agentsEnabled = true }
        }
        #endif
        super.init()
        if !isolated {
            panel.rememberedSize = settings.panelSize
            panel.rememberSize = { settings.panelSize = $0 }
        }
        model.panelLayout = { [panel] in panel.layout }
        model.applyPanelLayout = { [panel, settings] layout in
            panel.apply(layout, within: panel.visibleFrame)
            settings.foldersShown = panel.foldersShown
        }
        #if DEBUG
        // make shot WIDTH=<pt> opens a test run's panel at that width, as a user's resize would.
        if isolated, let width = LaunchOptions(arguments: CommandLine.arguments).panelWidth {
            panel.rememberedSize = CGSize(width: width, height: PanelController.defaultSize.height)
        }
        #endif
    }

    #if DEBUG || PERF_PROBES
    /// Tests, make run and make shot pass their own notes folder, and the unit test host runs inside
    /// XCTest. Each keeps settings in memory, so it never reads the user's notes folder or changes
    /// the user's settings (M8-P2-4).
    static func runsIsolated(arguments: [String], environment: [String: String]) -> Bool {
        LaunchOptions(arguments: arguments).notesRoot != nil || environment["XCTestConfigurationFilePath"] != nil
    }
    #endif

    #if DEBUG || PERF_PROBES
    /// A socket of its own, so an isolated run never takes over the installed app's.
    static func isolatedAgentSocket(chosen: String?) -> String {
        chosen ?? FileManager.default.temporaryDirectory.appendingPathComponent("margin-\(getpid())/agent.sock").path
    }
    #endif

    /// A socket left behind would look like a Margin that is listening.
    func applicationWillTerminate(_ notification: Notification) {
        model.closeAgents()
        // A code run's clock and folder go with the app, so the runs end here (M35.F2).
        CodeRunner.endAll()
        // No driver is let go on a quit, so each SSH tunnel's `ssh` ends here (M35.5).
        SSHTunnel.endAll()
    }

    /// A click on Margin's Dock icon opens its window, or brings an open one to the front (M39.6, M40.1).
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        panel.show()
        return false
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = MainMenu.make(delegate: self)
        dock.apply()
        panel.setFocusMode(settings.focusMode)
        startModel()
        startAgents()
        startDatabases()
        startHotkey()
        lockEncryptedNotesWithTheMac()
        // Runs a quit left going end, and their folders go. A test or isolated run leaves another Margin's runs alone.
        if !isolated {
            Task.detached {
                CodeRunner.sweepLeftovers(in: FileManager.default.temporaryDirectory)
                // An `ssh` a Margin that crashed left under launchd, with its port still open on this Mac (M35.5).
                SSHTunnel.sweepLeftovers()
            }
        }
        let statusMenu = StatusMenu.make(target: self)
        self.statusMenu = statusMenu
        let filler = WorkspaceMenu.Filler { [model] in model.workspaceRows }
        filler.target = self
        filler.opened = { [model] in Task { await model.refreshWorkspaces() } }
        statusMenu.items.first { $0.title == "Workspace" }?.submenu?.delegate = filler
        workspaceFiller = filler
        updates.onChange = { [weak self] offer in
            guard let self, let menu = self.statusMenu else { return }
            StatusMenu.show(offer, in: menu, target: self)
            panel.titleBar.show(offer)
        }
        panel.titleBar.onUpdate = { [weak self] in self?.updates.checkForUpdates(nil) }
        if checksForUpdates { updates.start() }
        statusItem = StatusItemController(menu: statusMenu) { [weak self] _ in
            self?.willToggleFromStatusItem?()
            self?.panel.show()
        }
        let launch = LaunchEvent.launch(isolated: isolated, event: NSAppleEventManager.shared().currentAppleEvent)
        self.launch = launch
        Logger(subsystem: "com.tayler.margin", category: "login").notice("launch \(launch.rawValue, privacy: .public)")
        if launch == .opened { panel.show() }
        LoginItemDefault.applyOnce(to: loginItem, settings: settings, bundle: Bundle.main.bundleURL)
        if let system = loginItem as? SystemLoginItem {
            Logger(subsystem: "com.tayler.margin", category: "login").notice("launch at login: \(system.status, privacy: .public)")
        }
        #if PERF_PROBES
        willToggleFromStatusItem = { [panelProbe] in panelProbe.begin() }
        panel.onOpened = { [panelProbe] window, focused in panelProbe.opened(window, focused: focused) }
        if let output = launchOptions.panelProbeOutput {
            Task { await runPanelProbe(writingTo: output) }
        }
        #endif
        #if PERF_PROBES
        if let output = launchOptions.launchProbeOutput { Task { await AppProbes.coldLaunch(editor: editor, to: output) } }
        if let output = launchOptions.openProbeOutput { Task { [model, editor] in await AppProbes.openLargeNotes(model: model, editor: editor, to: output) } }
        if let path = launchOptions.openAtLaunch {
            Task { [model, editor, launchOptions] in
                await editor.waitUntilReady()
                for _ in 0..<600 where model.notes.isEmpty { try? await Task.sleep(for: .milliseconds(50)) }
                await model.open(NoteID(relativePath: path))
                if let output = launchOptions.webProcessOutput {
                    try? Data("\(editor.webProcessIdentifier)\n".utf8).write(to: output)
                }
                if let text = launchOptions.runQuery { _ = try? await editor.send(.runCommand(RunCommand(name: "runQuery", text: text))) }
            }
        }
        #endif
        #if DEBUG || PERF_PROBES
        if let appearance = launchOptions.appearance { NSApp.appearance = NSAppearance(named: appearance) }
        if launchOptions.showPanel {
            Task { [weak self] in
                await self?.editor.waitUntilReady()
                if let mode = self?.launchOptions.mode { await self?.model.setMode(mode) }
                if self?.launchOptions.showMarks == true { await self?.model.toggleHideSyntax() }
                if self?.launchOptions.withoutMarks == true { await self?.model.toggleEditWithoutMarks() }
                if let version = self?.launchOptions.updateOffer { self?.panel.titleBar.show(UpdateOffer(version: version)) }
                if self?.launchOptions.findByMeaning == true, let model = self?.model {
                    model.semanticFile = FileManager.default.temporaryDirectory.appendingPathComponent("margin-\(getpid())/semantic.plist")
                    await model.setSemanticSearch(true)
                    await model.semanticBuild?.value
                }
                self?.panel.open()
                if let text = self?.launchOptions.search {
                    self?.panel.searchField.stringValue = text
                    await self?.model.search(text)
                }
                // The first note reaches the page a moment after the panel opens, later with AI on, and it
                // replaces the page's state. So the commands wait for it. A folder with no note sends none,
                // and the wait ends after two seconds.
                for _ in 0..<100 where self?.model.notesShown == 0 { try? await Task.sleep(for: .milliseconds(20)) }
                if let find = self?.launchOptions.find { _ = try? await self?.editor.send(.runCommand(RunCommand(name: "find", text: find))) }
                // make shot CARET=<text> puts the caret after the text, so a shot can show what follows the caret.
                if let text = self?.launchOptions.caret { _ = try? await self?.editor.send(.runCommand(RunCommand(name: "caret", text: text))) }
                if let command = self?.launchOptions.command {
                    if command == "palette" {
                        self?.showPalette(nil)
                    } else if command.hasPrefix("native."), let menu = NSApp.mainMenu {
                        // A menu command, such as make shot COMMAND=native.toggleAuthorship.
                        NativeCommands.run(command, in: menu)
                    } else {
                        _ = try? await self?.editor.send(.runCommand(RunCommand(name: command)))
                    }
                }
                // make shot AUDIO=<path> transcribes that recording in English, as Transcribe Audio… does after its panel (M41.8).
                if let audio = self?.launchOptions.transcribe { await self?.transcribe(URL(fileURLWithPath: audio), locale: Locale(identifier: "en_US")) }
                // make shot QUERY=<text> runs the SQL block that holds the text, against the -MarginDatabase connection.
                if let text = self?.launchOptions.runQuery { _ = try? await self?.editor.send(.runCommand(RunCommand(name: "runQuery", text: text))) }
            }
        }
        #endif
    }

    #if PERF_PROBES
    private struct ProbeError: Error, CustomStringConvertible {
        let message: String
        var description: String { message }
    }

    /// Opens the panel through the status item 55 times once the editor is warm, keeps the last
    /// 50, writes the p95 in the build/perf result format, and exits.
    private func runPanelProbe(writingTo output: URL) async {
        await editor.waitUntilReady()
        var samples: [Double] = []
        do {
            for run in 0..<55 {
                guard !panel.isOpen else { throw ProbeError(message: "the panel was still open before run \(run)") }
                let ms: Double
                do {
                    ms = try await panelProbe.measure { statusItem?.performClick() }
                } catch {
                    throw ProbeError(message: "run \(run): \(error)")
                }
                if run >= 5 { samples.append(ms) }
                panel.close()
                try await Task.sleep(for: .milliseconds(150))
            }
            let result: [String: Any] = [
                "metric": "Panel open, click to first frame with focus, warm",
                "value": PerfStats.percentile(samples, 95) ?? -1,
                "unit": "ms",
                "stat": "p95",
                "detail": ["runs": samples.count, "warmup": 5, "p50": PerfStats.percentile(samples, 50) ?? -1, "max": samples.max() ?? -1, "samples": samples.map { ($0 * 10).rounded() / 10 }],
            ]
            try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: output)
            exit(0)
        } catch {
            Logger(subsystem: "com.tayler.margin", category: "panel").error("panel probe failed: \(String(describing: error), privacy: .public)")
            exit(1)
        }
    }
    #endif

    func application(_ application: NSApplication, open urls: [URL]) {
        #if DEBUG
        for command in urls.compactMap(DebugCommand.init(url:)) {
            switch command {
            case .toggle:
                panel.toggle()
            case .open(let path):
                Task { [model] in await model.open(NoteID(relativePath: path.precomposedStringWithCanonicalMapping)) }
            case .help(let slug):
                showHelp(at: slug)
            }
        }
        #endif
    }

    /// M41.13: Shortcuts and Spotlight reach the running notes folder, and Spotlight holds each
    /// note's title and path. Set before the folder loads, so its first list reaches Spotlight.
    private func connectShortcuts() {
        IntentNotes.model = model
        IntentNotes.showPanel = { [weak self] in self?.panel.show() }
        model.spotlight = { added, removed, replacing in await SpotlightNotes.update(added: added, removed: removed, replacing: replacing) }
    }

    private func startModel() {
        connectShortcuts()
        panel.onClosedOverPalette = { [editor] in Task { _ = try? await editor.send(.closePalette) } }
        editor.onPaletteClosed = { [panel, weak editor] closed in
            panel.paletteClosed(restore: closed.ran != .page)
            guard closed.ran == .native, let id = closed.id else { return }
            // After this message's reply, since Export… and Print… hold the main thread in a sheet.
            Task { @MainActor [editor] in
                guard let menu = NSApp.mainMenu, !NativeCommands.run(id, in: menu), let said = NativeCommands.unavailable(id, in: menu) else { return }
                // A command that cannot run now says so, where the palette closed on nothing (M13-P3-4).
                _ = try? await editor?.send(.notice(Notice(text: said)))
            }
        }
        editor.onSave = { [model] save in await model.save(save) }
        // M38.F1: an HTML block that stopped the page answering keeps its scripts held after the reload.
        editor.onHung = { [model] in model.holdScriptsOfOpenNote() }
        editor.watching = { [weak self] in self?.panel.isOpen ?? false }
        editor.onReloaded = { [weak self, model] in
            Task {
                await model.sendSettings()
                await model.sendDefinitions()
                await model.sendCommands()
                await model.sendFormatBar()
                await model.sendTemplates(reloaded: true)
                await model.sendSnippets(reloaded: true)
                await model.sendSchemaConfig(reloaded: true)
                await model.sendHooks(reloaded: true)
                await model.sendOwnTheme(reloaded: true)
                await self?.sendAIState()
                await self?.sendPlugins()
                await model.sendMacros()
                await model.loadBindings()
                await model.reopen()
            }
        }
        model.onKeysResolved = { [weak self] keys, problem in self?.show(keys, problem: problem) }
        connectAI()
        settingsWindow.model.onShortcutChange = { [model] id, change in Task { await model.changeShortcut(id, change) } }
        settingsWindow.model.onResetShortcuts = { [model] in Task { await model.resetShortcuts() } }
        settingsWindow.model.onSetPlugin = { [weak self] name, on in self?.setPlugin(name, on: on) }
        settingsWindow.model.show(formatBar: settings.formatBar)
        settingsWindow.model.show(noteMenu: settings.noteMenu)
        settingsWindow.model.onNoteMenuChange = { [weak self] menu in
            self?.settings.noteMenu = menu
            self?.showNoteMenu()
        }
        showNoteMenu()
        settingsWindow.model.onFormatBarChange = { [settings, model] bar in
            settings.formatBar = bar
            Task { await model.sendFormatBar() }
        }
        Task { [weak self, model] in
            await model.sendSettings()
            await model.sendDefinitions()
            await model.sendCommands()
            await model.sendFormatBar()
            await model.sendTemplates()
            await model.sendSnippets()
            await model.sendSchemaConfig()
            await model.sendHooks()
            await self?.sendAIState()
            await model.loadBindings()
            if let file = model.bindingsFile {
                try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            }
            model.watchBindings()
        }
        // Answers follow the Mac's region and time zone, so a change to either reaches the page.
        for name in [NSLocale.currentLocaleDidChangeNotification, .NSSystemTimeZoneDidChange] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [model] _ in
                Task { @MainActor in await model.sendSettings() }
            }
        }
        editor.onListNotes = { [model] in model.noteIDs }
        editor.onNewNoteFromTemplate = { [weak self] template in self?.beginNewNote(template: template) }
        editor.onNewBlankNote = { [model] in Task { await model.newBlankNote() } }
        // The one place Margin reads the clipboard itself, and only when a snippet the user put in prints `$CLIPBOARD`.
        editor.onReadClipboard = { NSPasteboard.general.string(forType: .string) ?? "" }
        editor.onPasteImage = { [model] image in try await model.pasteImage(image) }
        editor.onRenameHeading = { [model, panel] request in
            await model.renameHeading(request) { question in await HeadingRenameSheet.ask(question, over: panel.panel) }
        }
        editor.onMoveSection = { [model, panel] request in
            await model.moveSection(request) { question in await MoveSectionSheet.ask(question, over: panel.panel) }
        }
        editor.onMergeNote = { [model, panel] request in
            await model.mergeNote(request) { question in await MergeNoteSheet.ask(question, over: panel.panel) }
        }
        editor.onRenameSchemaName = { [model, panel] request in
            await model.renameSchemaName(request) { question in await LinkUpdateAlert.ask(question, over: panel.panel) }
        }
        editor.onOpenNote = { [model] path in Task { await model.open(NoteID(relativePath: path.precomposedStringWithCanonicalMapping)) } }
        editor.noteExtensions = { [settings] in settings.extensions }
        editor.onOpenLink = { [model] href in Task { await model.openLink(href) } }
        editor.onOpenWikiLink = { [model] target, create in Task { await model.openWikiLink(target, create: create) } }
        editor.onLinkMentions = { [model] request in await model.linkMentions(request) }
        editor.onCaretSection = { [model] section in await model.caretMoved(section) }
        model.onRelatedChanged = { [panel, weak model] in panel.related.show(model?.related ?? []) }
        panel.related.onOpen = { [model] id in Task { await model.open(id) } }
        panel.related.onLink = { [model] note in Task { await model.link(note) } }
        editor.onListTasks = { [model] in await model.listTasks() }
        editor.onReadAgentFiles = { [model] in model.agentFiles() }
        editor.onShowAgentFile = { [model] path in await model.showAgentFile(path) }
        editor.onListLayouts = { [model] in model.layoutList() }
        editor.onSaveLayout = { [model] request in LayoutSaved(replaced: model.saveLayout(request)) }
        editor.onLoadLayout = { [model] name in await model.loadLayout(named: name) }
        editor.onDeleteLayout = { [model] name in model.deleteLayout(named: name) }
        editor.onOpenTask = { [model] request in await model.openTask(request) }
        editor.onExportSection = { [weak self] request in await self?.exportSection(request) }
        editor.onListSnapshots = { [model] id in model.listSnapshots(id) }
        editor.onReadEditorConfigs = { [model] id in model.editorConfigs(for: id) }
        editor.onReadProjectFile = { [model] request in model.projectFile(request) }
        editor.onReadValeFiles = { [model] id in model.valeFiles(for: id) }
        editor.onReadSnapshot = { [model] request in model.readSnapshot(request) }
        editor.onListBackups = { [model] in await model.listBackups() }
        editor.onListBackupNotes = { [model] name in await model.listBackupNotes(name) }
        editor.onRestoreFromBackup = { [model] request in await model.restoreFromBackup(request) }
        editor.onShowBackup = { [model] name in await model.showBackup(name) }
        flushBeforeCloseAndSleep(model: model, panel: panel, sleep: sleepGate)
        if settings.foldersShown { panel.toggleFolders() }
        connectSearch(model: model, field: panel.searchField, list: list, folders: folderColumn, focusEditor: { [panel, editor] in
            panel.panel.makeFirstResponder(editor.webView)
            _ = try? await editor.send(.runCommand(RunCommand(name: "focus")))
        }, askToUpdateLinks: { [panel] renamed in
            await LinkUpdateAlert.ask(renamed, over: panel.panel)
        }, noteChanged: { [model, panel] in showOpenNote(model, in: panel) })
        connectHeader(model: model, panel: panel, list: list, field: panel.searchField) { [weak self] action in
            switch action {
            case .copyHTML: self?.copyAsHTML(nil)
            case .share: self?.shareNote(nil)
            case .export: self?.exportNote(nil)
            case .print: self?.printNote(nil)
            case .trash: if let id = self?.model.openNote { self?.trash(id) }
            case .command(let id):
                // A native command runs as its menu item does, and a page command in the page.
                if id.hasPrefix("native."), let menu = NSApp.mainMenu { _ = NativeCommands.run(id, in: menu) } else { Task { await self?.model.runPageCommand(id) } }
            case .help: self?.showHelp(nil)
            case .stopRecording: self?.recordAudio(nil)
            case .pin, .rename, .reveal, .fullScreen: break
            }
        }
        // Record Audio (M41.10): the header shows the recording's time and Stop while it runs.
        model.onRecording = { [panel] since in panel.editorHeader.showRecording(since: since, now: Date()) }
        list.onReturnAction = { [panel] action in panel.band.show(hint: action) }
        list.onTrash = { [weak self] id in self?.trash(id) }
        list.onEmptyFolder = { [weak self] empty in self?.showEmptyFolder(empty) }
        if !sleepGate.register() { Logger(subsystem: "com.tayler.margin", category: "model").error("could not register for sleep notifications") }
        model.onNeedsFolder = { [weak self] suggested in self?.askForFolder(suggesting: suggested) }
        editor.pluginsOn = { [pluginSwitches, model] in model.folder.map { pluginSwitches.on(in: $0) } ?? [] }
        model.onPluginsChanged = { [weak self] in
            self?.showPlugins()
            Task { await self?.sendPlugins() }
        }
        model.onFolderReady = { [weak self, panel, editor, model, settingsWindow] in
            editor.notesRoot = model.folder
            settingsWindow.model.folder = model.folder
            settingsWindow.model.folderProblem = nil
            self?.showPlugins()
            Task {
                await self?.sendPlugins()
                await model.sendMacros()
            }
            panel.showEditor()
        }
        settingsWindow.model.chooseFolder = { [weak self] in
            if let folder = self?.pickFolder() { self?.choose(folder, remember: true) }
        }
        model.onWorkspacesChanged = { [weak self, model, settingsWindow] in
            settingsWindow.model.show(workspaces: model.workspaceRows)
            settingsWindow.model.show(repositories: model.repositories, problem: nil)
            model.onResultsChanged?()
            self?.workspaceHotkeys.listen(to: model.workspaceRows)
        }
        settingsWindow.model.onRenameWorkspace = { [model] path, name in model.renameWorkspace(path, to: name) }
        settingsWindow.model.onRemoveWorkspace = { [model] path in model.removeWorkspace(path) }
        list.onWorkspace = { [weak self] path in self?.switchWorkspace(to: path, showing: false) }
        list.onAddWorkspace = { [weak self] in self?.addWorkspace(nil) }
        editor.onListWorkspaces = { [model] in
            await model.refreshWorkspaces()
            return WorkspaceList(workspaces: model.workspaceRows.map {
                WorkspaceEntry(path: $0.path, name: $0.name, place: ($0.path as NSString).abbreviatingWithTildeInPath, missing: $0.missing, current: $0.current)
            })
        }
        editor.onSwitchWorkspace = { [model] path in WorkspaceSwitched(problem: await model.switchWorkspace(path)) }
        editor.onRunCode = { [model] request in await model.runCode(request) }
        editor.onListRepositories = { [model] in model.repositoryList() }
        editor.onPickRepoFile = { [model] request in model.pickRepoFile(request) }
        editor.onReadRepoLines = { [model] request in model.readRepoLines(request) }
        editor.onListAffected = { [model] in await model.affectedDocs() }
        editor.onOpenAffected = { [model] request in await model.openAffected(request) }
        model.pickFile = { root in
            let open = NSOpenPanel()
            open.canChooseFiles = true
            open.canChooseDirectories = false
            open.directoryURL = root
            open.prompt = "Use File"
            NSApp.activate()
            return open.runModal() == .OK ? open.url : nil
        }
        settingsWindow.model.onAddRepository = { [model, settingsWindow] in
            let open = NSOpenPanel()
            open.canChooseFiles = false
            open.canChooseDirectories = true
            open.prompt = "Add Repository"
            NSApp.activate()
            guard open.runModal() == .OK, let url = open.url else { return }
            let problem = model.addRepository(url)
            settingsWindow.model.show(repositories: model.repositories, problem: problem)
        }
        settingsWindow.model.onRemoveRepository = { [model] name in model.removeRepository(named: name) }
        editor.onStopCode = { [model] request in await model.stopCode(request) }
        // M14.13: the definitions note is any note in the notes folder.
        settingsWindow.model.chooseDefinitions = { [model, settingsWindow] in
            let open = NSOpenPanel()
            open.canChooseDirectories = false
            open.canChooseFiles = true
            open.directoryURL = model.folder
            open.prompt = "Use Note"
            NSApp.activate()
            guard open.runModal() == .OK, let url = open.url else { return }
            Task { @MainActor in
                let problem = await model.pickDefinitions(url)
                settingsWindow.model.show(calcDefinitions: model.definitionsNote, problem: problem)
            }
        }
        settingsWindow.model.onClearDefinitions = { [model] in Task { await model.setDefinitions(nil) } }
        model.schedulesBackups = true
        #if DEBUG
        if let folder = launchOptions.trashFolder { model.trashItem = NoteStoreTrash.into(folder) }
        if let log = launchOptions.finderLog {
            let write: @MainActor (URL) -> Void = { folder in
                let lines = ((try? String(contentsOf: log, encoding: .utf8)) ?? "") + folder.path + "\n"
                try? lines.write(to: log, atomically: true, encoding: .utf8)
            }
            model.openInFinder = write
            settingsWindow.model.openInFinder = write
        }
        if isolated { for folder in launchOptions.workspaces.reversed() { model.workspaces.opened(folder) } }
        model.start(override: launchOptions.notesRoot, askEvenIfSaved: launchOptions.firstRun)
        #elseif PERF_PROBES
        // The probes point Perf builds at their own folders, never at the user's notes.
        model.start(override: launchOptions.notesRoot, askEvenIfSaved: false)
        #else
        model.start(override: nil, askEvenIfSaved: false)
        #endif
    }

    /// The panel toggles on the shortcut in settings, and Settings can change it. The unit test
    /// host registers none, so ⌃⌥N during make check never opens a panel.
    private func startHotkey() {
        settingsWindow.model.onEditorChange = { [model, panel] setting in
            Task {
                await model.change(setting)
                if case .focusMode(let on) = setting { panel.setFocusMode(on) }
            }
        }
        settingsWindow.model.onFileChange = { [model] setting in Task { await model.change(setting) } }
        settingsWindow.model.holdsNotes = { [model] name in model.holdsNotes(in: name) }
        settingsWindow.model.onPageMarksChange = { [settings] header, footer in
            settings.pdfHeader = header
            settings.pdfFooter = footer
        }
        settingsWindow.model.onPDFCoverChange = { [settings] on in settings.pdfCover = on }
        settingsWindow.model.onPDFTemplateChange = { [settings] name in settings.pdfTemplate = name }
        settingsWindow.model.onOwnThemeChange = { [settings, model] name in
            settings.ownTheme = name
            Task { await model.sendOwnTheme() }
        }
        settingsWindow.model.onLaunchAtLoginChange = { [weak self] on in self?.setLaunchAtLogin(on) }
        settingsWindow.model.onShowInDockChange = { [weak self] on in self?.dock.set(on) }
        settingsWindow.model.onChecksDailyChange = { [weak self] on in self?.updates.checksDaily = on }
        settingsWindow.model.show(hotkey: settings.hotkey)
        settingsWindow.model.onWorkspaceHotkeyChange = { [model, settingsWindow] path, shortcut in
            let problem = model.setWorkspaceHotkey(shortcut, for: path)
            // A refused hotkey changes nothing, so the recorder is shown the hotkey it had again.
            if problem != nil { settingsWindow.model.show(workspaces: model.workspaceRows) }
            return problem
        }
        settingsWindow.model.onHotkeyChange = { [weak self, model, settingsWindow] shortcut in
            if let problem = model.workspaces.panelRefusal(shortcut) {
                settingsWindow.model.show(hotkey: self?.settings.hotkey)
                settingsWindow.model.hotkeyProblem = problem
                return
            }
            settingsWindow.model.hotkeyProblem = nil
            self?.settings.hotkey = shortcut
            self?.hotkey.listen(to: shortcut)
            if self?.panel.emptyFolder != nil { self?.showEmptyFolder(true) }
        }
        guard ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil else { return }
        hotkey.listen(to: settings.hotkey)
        workspaceHotkeys.listen(to: model.workspaceRows)
    }

    private func askForFolder(suggesting suggested: URL) {
        #if DEBUG
        let remember = !launchOptions.firstRun
        #else
        let remember = true
        #endif
        let view = FirstRunView(
            suggested: suggested,
            onUseSuggested: { [weak self] in self?.choose(suggested, remember: remember) },
            onChoose: { [weak self] in
                if let folder = self?.pickFolder() { self?.choose(folder, remember: remember) }
            }
        )
        firstRunView = view
        panel.askOnFirstRun(view)
    }

    private func pickFolder() -> URL? {
        let open = NSOpenPanel()
        open.canChooseDirectories = true
        open.canChooseFiles = false
        open.canCreateDirectories = true
        open.prompt = "Use Folder"
        NSApp.activate()
        return open.runModal() == .OK ? open.url : nil
    }

    /// Switches to `folder`, or shows why it cannot be used in the first-run view and Settings.
    private func choose(_ folder: URL, remember: Bool) {
        Task { [model, settingsWindow, weak self] in
            do {
                try await model.choose(folder, remember: remember)
                self?.firstRunView = nil
            } catch {
                let sentence = NotesFolderProblem.sentence(for: error, folder: folder)
                Logger(subsystem: "com.tayler.margin", category: "model").error("could not use \(folder.path, privacy: .public): \(String(describing: error), privacy: .public)")
                self?.firstRunView?.show(problem: sentence)
                settingsWindow.model.folderProblem = sentence
            }
        }
    }

    /// ⌥⌘C: the note as HTML, rich text and plain text, or a notice saying why not.
    @objc func copyAsHTML(_ sender: Any?) {
        Task {
            do {
                Clipboard.copyHTML(try await model.renderedHTML().html)
            } catch {
                _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
            }
        }
    }

    /// ⌘[ and ⌘]: back and forward through the notes opened this session (M16.5).
    @objc func goBack(_ sender: Any?) {
        Task { await model.goBack() }
    }

    @objc func goForward(_ sender: Any?) {
        Task { await model.goForward() }
    }

    /// Note Health: the open note's links that lead nowhere, in a panel above the editor (M16.3).
    @objc func showNoteHealth(_ sender: Any?) {
        Task {
            do {
                _ = try await editor.send(.noteHealth(try await model.noteHealth()))
            } catch {
                _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
            }
        }
    }

    /// Copy as Markdown: the note's source on the pasteboard as text and as Markdown.
    @objc func copyAsMarkdown(_ sender: Any?) {
        Task {
            do {
                Clipboard.copyMarkdown(try await model.markdownSource())
            } catch {
                _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
            }
        }
    }

    /// Copy as Plain Text: the note as plain text with its answers, as Export as Plain Text writes it.
    @objc func copyAsPlainText(_ sender: Any?) {
        Task {
            do {
                Clipboard.copyPlainText(try await model.renderedHTML().text)
            } catch {
                _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
            }
        }
    }

    /// Share…: the share picker with the note as rich text and its Markdown file (D16), under the
    /// header's note menu.
    @objc func shareNote(_ sender: Any?) {
        let header = panel.editorHeader
        guard let anchor = header.isHidden ? panel.panel.contentView : header.noteMenu else { return }
        Task {
            do {
                try await ShareAction(model: model, picker: SystemSharePicker()).run(over: anchor)
            } catch {
                _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
            }
        }
    }

    /// Insert Image…: an open panel for one image, saved into the attachments folder and linked at the caret (M24.58).
    @objc func insertImage(_ sender: Any?) {
        Task {
            guard let url = await ImagePanel.ask(over: panel.panel) else { return }
            do {
                try await model.insertImage(from: url)
            } catch {
                _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
            }
        }
    }

    /// Transcribe Audio…: an open panel for one recording and its language, copied into the attachments
    /// folder, linked at the caret, and transcribed on this Mac below the link (M41.8).
    @objc func transcribeAudio(_ sender: Any?) {
        Task {
            guard let (url, locale) = await AudioPanel.ask(over: panel.panel) else { return }
            await transcribe(url, locale: locale)
        }
    }

    /// Record Audio (M41.10): starts recording, the header showing its time and Stop, and chosen again,
    /// or with Stop, stops it, links the recording and transcribes it on this Mac.
    @objc func recordAudio(_ sender: Any?) {
        Task {
            do {
                if model.recordingSince == nil {
                    try await model.startRecording()
                } else {
                    _ = try? await editor.send(.notice(Notice(text: "Transcribing the recording on this Mac.")))
                    try await model.stopRecording(locale: await MicrophoneRecorder.language())
                }
            } catch {
                _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
            }
        }
    }

    private func transcribe(_ url: URL, locale: Locale) async {
        _ = try? await editor.send(.notice(Notice(text: "Transcribing \(url.lastPathComponent) on this Mac.")))
        do {
            try await model.transcribeAudio(from: url, locale: locale)
        } catch {
            _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
        }
    }

    /// Import…: an open panel for documents. Each one chosen becomes a note, and the last is left open (M24.10).
    @objc func importDocument(_ sender: Any?) {
        Task {
            for url in await ImportPanel.ask(over: panel.panel) {
                do {
                    try await model.importDocument(url)
                } catch {
                    _ = try? await editor.send(.notice(Notice(text: "Could not import \(url.lastPathComponent). \(error.localizedDescription)")))
                }
            }
        }
    }

    /// Export…: a save panel with HTML, PDF, Tagged PDF, plain text or a Markdown folder.
    @objc func exportNote(_ sender: Any?) {
        Task {
            do {
                let rendered = try await model.renderedHTML()
                guard let (url, format) = await ExportPanel.ask(title: rendered.title, over: panel.panel) else { return }
                switch format {
                case .pdf: try await model.notePDF(of: rendered).write(to: url, options: .atomic)
                case .taggedPDF: try await model.noteTaggedPDF(title: rendered.title).write(to: url, options: .atomic)
                case .plainText: try Exporter.writeText(rendered.text, to: url)
                case .html: try Exporter.writeHTML(try await model.noteHTML(of: rendered), to: url)
                case .markdown:
                    guard let root = model.folder else { return }
                    try Exporter.writeMarkdownBundle(try await model.markdownBundle(), from: root, to: url, trash: model.trashItem)
                }
            } catch {
                _ = try? await editor.send(.notice(Notice(text: "Could not export the note. \(error.localizedDescription)")))
            }
        }
    }

    /// Export Notes Folder…: a save panel for a folder named for the notes folder, then a notice (M24.28).
    @objc func exportNotesFolder(_ sender: Any?) {
        Task {
            guard let name = model.folder?.lastPathComponent, let (url, format) = await FolderExportPanel.ask(name: name, over: panel.panel) else { return }
            do {
                let outcome = try await model.exportFolder(to: url, format: format)
                _ = try? await editor.send(.notice(Notice(text: FolderExport.words(outcome))))
            } catch {
                _ = try? await editor.send(.notice(Notice(text: "Could not export the notes folder. \(error.localizedDescription)")))
            }
        }
    }

    /// Export Section…: Export…'s save panel, named for the section's heading (M24.321).
    private func exportSection(_ request: ExportSection) async {
        guard let (url, format) = await ExportPanel.ask(title: request.bundle.title, over: panel.panel) else { return }
        do {
            try await model.exportSection(request, as: format, to: url)
        } catch {
            _ = try? await editor.send(.notice(Notice(text: "Could not export the section. \(error.localizedDescription)")))
        }
    }

    /// Export Listed Notes…: the notes the list shows, through Export Notes Folder…'s save panel (M24.32).
    @objc func exportListedNotes(_ sender: Any?) {
        Task {
            let listed = Set(model.results.map(\.id))
            guard !listed.isEmpty else {
                _ = try? await editor.send(.notice(Notice(text: "The list shows no notes to export.")))
                return
            }
            guard let (url, format) = await FolderExportPanel.ask(name: "Listed Notes", over: panel.panel) else { return }
            do {
                let outcome = try await model.exportFolder(to: url, format: format, only: listed)
                _ = try? await editor.send(.notice(Notice(text: FolderExport.words(outcome))))
            } catch {
                _ = try? await editor.send(.notice(Notice(text: "Could not export the listed notes. \(error.localizedDescription)")))
            }
        }
    }

    /// Export Diagram…: the diagram at the caret as an SVG or a PNG, through a save panel (M24.14).
    @objc func exportDiagram(_ sender: Any?) {
        Task {
            do {
                guard let diagram = try await model.renderedDiagram(),
                      let (url, format) = await DiagramPanel.ask(name: diagram.name, over: panel.panel) else { return }
                try await DiagramExporter.write(diagram, as: format, to: url)
            } catch {
                _ = try? await editor.send(.notice(Notice(text: "Could not export the diagram. \(error.localizedDescription)")))
            }
        }
    }

    /// ⌘P: the note's PDF, through the print panel over Margin's panel.
    @objc func printNote(_ sender: Any?) {
        Task {
            do {
                let pages = try await model.notePDF()
                guard let document = PDFDocument(data: pages), let operation = document.printOperation(for: NSPrintInfo.shared, scalingMode: .pageScaleNone, autoRotate: true) else { return }
                operation.runModal(for: panel.panel, delegate: nil, didRun: nil, contextInfo: nil)
            } catch {
                _ = try? await editor.send(.notice(Notice(text: "Could not print the note. \(error.localizedDescription)")))
            }
        }
    }

    /// ⌘⌫ from the list or the search field: the selected note goes to the Trash, with an Undo
    /// toast for 8 seconds and ⌘Z in the panel. With no row selected nothing goes, since the open
    /// note may be one a search left out of the list (M3-P2-5).
    @objc func trashNote(_ sender: Any?) {
        guard panel.isOpen, let id = list.selectedNote else { return }
        trash(id)
    }

    private func showEmptyFolder(_ empty: Bool) {
        if empty {
            panel.showEmptyFolder(EmptyFolderView(hotkey: settings.hotkey?.description, keys: keyLabels))
        } else {
            panel.hideEmptyFolder()
        }
    }

    private let trashUndo = TrashUndo()
    /// The keys the menus hold now, for labels outside the menus.
    private var keyLabels = KeyLabels.defaults

    /// Moves `id` to the Trash with the Undo toast and ⌘Z, for ⌘⌫ and a row's Move to Trash.
    private func trash(_ id: NoteID) {
        Task {
            guard let trashed = await model.trash(id) else { return }
            trashUndo.register(trashed, on: panel.panel.undoManager) { [weak self] trashed in self?.restore(trashed, fromToast: false) }
            panel.showToast("Moved \"\(trashed.title)\" to Trash", action: "Undo") { [weak self] in
                self?.restore(trashed, fromToast: true)
            }
        }
    }

    /// Renames a tag across the folder, after a sheet that counts the notes first (M28.9).
    @objc func renameTag(_ sender: Any?) { changeAcrossNotes(.renameTag) }
    @objc func renameProperty(_ sender: Any?) { changeAcrossNotes(.renameProperty) }
    /// Sets a property on the notes the list shows, which a search or saved search narrows.
    @objc func setPropertyOnListedNotes(_ sender: Any?) { changeAcrossNotes(.setProperty) }

    /// Replaces text across the folder, after a sheet that previews each changed line (M24.20).
    @objc func replaceInNotes(_ sender: Any?) {
        if !panel.isOpen { panel.open() }
        Task {
            guard let change = await ReplaceSheet.ask(over: panel.panel, preview: { [model] find, replacement, pattern in await model.replacePreview(find, with: replacement, pattern: pattern) }) else { return }
            await applyAcrossNotes(change, named: ReplaceSheet.text.title)
        }
    }

    private func changeAcrossNotes(_ kind: BulkEditSheet.Kind) {
        if !panel.isOpen { panel.open() }
        Task {
            guard let change = await BulkEditSheet.ask(kind, listed: model.results.map(\.id), over: panel.panel, count: { [model] change in await model.notes(for: change).count }) else { return }
            await applyAcrossNotes(change, named: BulkEditSheet.text(kind).title)
        }
    }

    private func applyAcrossNotes(_ change: AppModel.BulkChange, named name: String) async {
        if let problem = AppModel.problem(with: change) {
            panel.showToast(problem, action: "OK") { [panel] in panel.hideToast() }
            return
        }
        let result = await model.apply(change)
        guard !result.applied.isEmpty else {
            panel.showToast(BulkEditSheet.doneLine(change, result), action: "OK") { [panel] in panel.hideToast() }
            return
        }
        panel.panel.undoManager?.registerUndo(withTarget: self) { delegate in
            MainActor.assumeIsolated { delegate.undoChangeAcrossNotes(fromToast: false) }
        }
        panel.panel.undoManager?.setActionName(name)
        panel.showToast(BulkEditSheet.doneLine(change, result), action: "Undo") { [weak self] in
            self?.undoChangeAcrossNotes(fromToast: true)
        }
    }

    private func undoChangeAcrossNotes(fromToast: Bool) {
        if fromToast { panel.panel.undoManager?.removeAllActions(withTarget: self) }
        panel.hideToast()
        Task {
            let result = await model.undoBulk()
            if let held = result.held.first { panel.showToast(held.reason, action: "OK") { [panel] in panel.hideToast() } }
        }
    }

    /// Undo from the toast also takes the ⌘Z step away, and ⌘Z also takes the toast away.
    private func restore(_ trashed: AppModel.Trashed, fromToast: Bool) {
        if fromToast { trashUndo.drop(trashed, from: panel.panel.undoManager) }
        panel.hideToast()
        Task { await model.restore(trashed) }
    }

    /// ⌘⇧R.
    @objc func revealNote(_ sender: Any?) {
        model.revealOpenNote()
    }

    /// ⌘\.
    @objc func toggleList(_ sender: Any?) {
        if panel.isOpen { panel.toggleList() }
    }

    /// ⌃⌘S: the folder column beside the note list (M24.47), which Margin remembers.
    /// Larger Panel, Smaller Panel and Default Panel Size (M24.581), the way with no drag to resize the panel.
    @objc func largerPanel(_ sender: Any?) {
        panel.largerPanel(within: panel.visibleFrame)
    }

    @objc func smallerPanel(_ sender: Any?) {
        panel.smallerPanel(within: panel.visibleFrame)
    }

    @objc func defaultPanelSize(_ sender: Any?) {
        panel.defaultPanelSize(within: panel.visibleFrame)
    }

    @objc func toggleFolders(_ sender: Any?) {
        guard panel.isOpen else { return }
        panel.toggleFolders()
        settings.foldersShown = panel.foldersShown
    }

    /// ⌘R: the selected note's title goes into the search field to edit.
    @objc func renameNote(_ sender: Any?) {
        guard panel.isOpen else { return }
        list.beginRename(in: panel.searchField)
        panel.focusSearch()
    }

    /// ⌘N, and New Note in the status item menu: the panel opens with an empty search field that
    /// asks for the new note's title.
    @objc func newNote(_ sender: Any?) {
        beginNewNote(template: nil)
    }

    /// The search field asks for the new note's title. With a template, which the palette's New
    /// Note from Template chose, the note starts from it.
    private func beginNewNote(template: String?) {
        if !panel.isOpen { panel.open() }
        list.beginNewNote(in: panel.searchField, template: template)
        panel.focusSearch()
    }

    /// A workspace chosen in the status item's menu (M34.3).
    @objc func switchWorkspace(_ sender: Any?) {
        guard let path = (sender as? NSMenuItem)?.representedObject as? String else { return }
        switchWorkspace(to: path, showing: true)
    }

    /// Switches, and says why in the panel when it did not. A choice from the status item's menu
    /// opens the panel, since nothing else shows the switch.
    private func switchWorkspace(to path: String, showing: Bool) {
        Task { [model, panel] in
            let problem = await model.switchWorkspace(path)
            if showing { panel.show() }
            if let problem { panel.showToast(problem, action: "OK") { [panel] in panel.hideToast() } }
        }
    }

    /// Add Workspace…: picks a folder and opens it as the notes folder, which adds it to the list.
    @objc func addWorkspace(_ sender: Any?) {
        if let folder = pickFolder() { choose(folder, remember: true) }
    }

    /// ⌘,. The panel floats above other windows, so an unpinned one closes and leaves Settings in view.
    @objc func showSettings(_ sender: Any?) {
        if panel.isOpen, !panel.isPinned { panel.close() }
        showAI()
        settingsWindow.model.show(editor: settings.editor)
        settingsWindow.model.show(attachmentsFolder: settings.attachmentsFolder, extraExtensions: settings.extraExtensions)
        settingsWindow.model.show(pdfHeader: settings.pdfHeader, footer: settings.pdfFooter)
        settingsWindow.model.show(pdfCover: settings.pdfCover)
        settingsWindow.model.show(showInDock: settings.showInDock)
        if checksForUpdates { settingsWindow.model.show(checksDaily: updates.checksDaily) }
        settingsWindow.model.show(templates: ExportTemplates.names(in: model.folder), chosen: settings.pdfTemplate)
        settingsWindow.model.show(ownThemes: OwnThemes.names(in: model.folder), chosen: settings.ownTheme)
        settingsWindow.model.show(calcDefinitions: model.definitionsNote, problem: nil)
        settingsWindow.model.show(hotkey: settings.hotkey)
        settingsWindow.model.show(launchAtLogin: loginItem.isEnabled)
        settingsWindow.model.show(semanticSearch: settings.semanticSearch)
        settingsWindow.model.show(complete: settings.completeAsYouType)
        showPlugins()
        // A folder may have gone or come back since the list was last shown.
        settingsWindow.model.show(workspaces: model.workspaceRows)
        Task { [model] in await model.refreshWorkspaces() }
        settingsWindow.show()
    }

    /// Tells the page which plugins are on, so it makes each one's frame (M32.31).
    private func sendPlugins() async {
        _ = try? await editor.send(.setPlugins(PluginsMessage(plugins: pluginSwitches.specs(in: model.folder))))
    }

    /// Lists the notes folder's plugins in Settings, with which are on (M32.2).
    private func showPlugins(problem: String? = nil) {
        guard let root = model.folder else { return settingsWindow.model.show(plugins: [], on: [], problem: problem) }
        settingsWindow.model.show(plugins: PluginFolder.list(in: root), on: pluginSwitches.on(in: root), problem: problem)
    }

    private func setPlugin(_ name: String, on: Bool) {
        guard let root = model.folder else { return showPlugins(problem: "Choose a notes folder first.") }
        do {
            try pluginSwitches.set(name, on: on, in: root)
            showPlugins()
            Task { await sendPlugins() }
        } catch let refusal as PluginSwitches.Refusal {
            showPlugins(problem: refusal.reason)
        } catch {
            showPlugins(problem: "Margin could not save the change. \(error.localizedDescription)")
        }
    }

    /// ⌘W closes the window in front: Settings when it is, or else the panel.
    @objc func closePanel(_ sender: Any?) {
        if let key = NSApp.keyWindow, key !== panel.panel {
            key.performClose(sender)
        } else if panel.isOpen {
            panel.close()
        }
    }

    /// Encrypt Note and Decrypt Note act on the open note, the one whose text the page holds (M42.31).
    @objc func encryptNote(_ sender: Any?) {
        Task { await model.encryptOpenNote() }
    }

    /// Encrypt Folder… asks first, since it seals every note in the folder and below it (M42.4).
    @objc func encryptFolder(_ sender: Any?) {
        guard let folder = model.folderToEncrypt else { return }
        let alert = NSAlert()
        alert.messageText = "Encrypt the notes in \(folder)?"
        alert.informativeText = "Margin writes each note in \(folder), and in the folders inside it, as an age file for this Mac's key, then deletes the plain files and their snapshots. New notes there are encrypted too."
        alert.addButton(withTitle: "Encrypt")
        alert.addButton(withTitle: "Cancel")
        Task {
            guard await alert.answer(over: panel.panel) == .alertFirstButtonReturn else { return }
            await model.encryptFolder(folder)
        }
    }

    @objc func lockEncryptedNotes(_ sender: Any?) {
        Task { await model.lockEncryptedNotes() }
    }

    /// Export Encryption Key… says what the file gives before it asks where to put it (D60).
    @objc func exportEncryptionKey(_ sender: Any?) {
        let alert = NSAlert()
        alert.messageText = "Export the key for encrypted notes?"
        alert.informativeText = "Anyone with the file can read every note encrypted with this key. Keep it somewhere only you can open, such as a password manager, and import it on your other Mac."
        alert.addButton(withTitle: "Export…")
        alert.addButton(withTitle: "Cancel")
        Task {
            guard await alert.answer(over: panel.panel) == .alertFirstButtonReturn else { return }
            let save = NSSavePanel()
            save.nameFieldStringValue = "Margin key.txt"
            save.message = "Margin writes the key as an age identity file, which the age tool reads too."
            guard await save.beginSheetModal(for: panel.panel) == .OK, let file = save.url else { return }
            await model.exportEncryptionKey(to: file)
        }
    }

    @objc func importEncryptionKey(_ sender: Any?) {
        let open = NSOpenPanel()
        open.canChooseDirectories = false
        open.allowsMultipleSelection = false
        open.message = "Choose an age identity file, such as one Export Encryption Key… wrote on another Mac."
        Task {
            guard await open.beginSheetModal(for: panel.panel) == .OK, let file = open.url else { return }
            await model.importEncryptionKey(from: file)
        }
    }

    /// The keys lock when the Mac sleeps or its screen locks (D60).
    private func lockEncryptedNotesWithTheMac() {
        NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.willSleepNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.lockEncryptedNotes(nil) }
        }
        DistributedNotificationCenter.default().addObserver(forName: Notification.Name("com.apple.screenIsLocked"), object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.lockEncryptedNotes(nil) }
        }
    }

    @objc func decryptNote(_ sender: Any?) {
        Task { await model.decryptOpenNote() }
    }

    /// ⌥⌘P: pins or unpins the selected note, or the open one when no row is selected.
    @objc func togglePinNote(_ sender: Any?) {
        guard let id = list.selectedNote ?? model.openNote else { return }
        Task { await model.togglePin(id) }
    }

    /// ⌃⌘P.
    @objc func togglePin(_ sender: Any?) {
        panel.togglePin()
    }

    /// ⌘/: the page shows the sheet from the command table.
    private var showsAuthorship = false

    @objc func toggleAuthorship(_ sender: Any?) {
        showsAuthorship.toggle()
        let shown = showsAuthorship
        Task { _ = try? await editor.send(.showAuthorship(ShowAuthorship(shown: shown))) }
    }

    @objc func showShortcuts(_ sender: Any?) {
        Task { _ = try? await editor.send(.showShortcuts) }
    }

    private func startDatabases() {
        let window = settingsWindow.model
        let runner = DatabaseRunner(store: databases.store)
        editor.onQueryTarget = { runner.target(named: $0) }
        editor.onRunQuery = { await runner.run($0) }
        #if PERF_PROBES
        if let log = launchOptions.queryLog {
            editor.onRunQuery = { [editor] query in
                let reply = await runner.run(query)
                try? Data("rows \(reply.rows.count)\n".utf8).write(to: log)
                // A hidden panel may never draw the table, which would leave the memory probe measuring rows the page only holds.
                Task {
                    try? await Task.sleep(for: .seconds(3))
                    let drawn = try? await editor.webView.callAsyncJavaScript("return document.querySelectorAll('[aria-label=\"Query result\"] tbody tr').length", arguments: [:], contentWorld: .page)
                    try? Data("rows \(reply.rows.count)\ndrawn \((drawn as? Int) ?? -1)\n".utf8).write(to: log)
                }
                return reply
            }
        }
        #endif
        editor.onImportSchema = { await runner.schema(named: $0) }
        editor.onEvaluateBase = { [model] request in await model.index.evaluate(request, today: AppModel.today()) }
        editor.onReadNote = { [model] in await model.readNote($0) }
        editor.onPeekNote = { [model] in await model.peekNote($0) }
        editor.onPeekLink = { [model] in await model.peekLink($0) }
        editor.onWriteNote = { [model] in await model.writeNote($0) }
        editor.onSaveMacro = { [model, panel] request in await model.saveMacro(request) { count in await MacroNameSheet.ask(count, over: panel.panel) } }
        editor.onUndoNoteWrite = { [model] in await model.undoNoteWrite($0) }
        editor.onCancelQuery = { name in Task { await runner.cancel(name) } }
        // A double-click in the preview and Show in Preview ask for the other pane, as the View menu's commands do.
        editor.onShowMode = { [model] mode in Task { await model.setMode(mode) } }
        editor.onCopyText = { [model] in model.copyText($0) }
        let showAll = { [databases] in
            let found = databases.connections()
            window.show(connections: found.list, problem: found.problem)
        }
        window.onSaveConnection = { [databases] draft in
            let problem = databases.save(draft)
            runner.prune()
            showAll()
            return problem
        }
        window.onConfirmRemove = { [settingsWindow] name in
            let alert = NSAlert()
            alert.messageText = "Remove \(name)?"
            alert.informativeText = "Its password goes from the Keychain too, and a note that names it can't run until a connection of that name is added again."
            alert.addButton(withTitle: "Remove")
            alert.addButton(withTitle: "Cancel")
            return await alert.answer(over: settingsWindow.window) == .alertFirstButtonReturn
        }
        window.onRemoveConnection = { [databases] id in
            let problem = databases.remove(id)
            runner.prune()
            showAll()
            if let problem { window.show(connections: window.connections, problem: problem) }
        }
        window.onTestConnection = { [databases] in await databases.test($0) }
        window.onChooseDatabaseFile = {
            let panel = NSOpenPanel()
            panel.canChooseDirectories = false
            return panel.runModal() == .OK ? panel.url?.path : nil
        }
        showAll()
    }

    private func startAgents() {
        let window = settingsWindow.model
        window.helperPath = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/margin").path
        window.onCopySetup = { [model] in model.copyText($0) }
        window.onAgentsChange = { [model] on in
            model.setAgents(on)
            window.show(agents: on, problem: model.agentProblem)
        }
        model.onAgentEvents = { window.show(agentEvents: $0) }
        if settings.agentsEnabled { model.setAgents(true) }
        window.show(agents: settings.agentsEnabled, problem: model.agentProblem)
    }

    private static let aiLog = Logger(subsystem: "com.tayler.margin", category: "ai")

    private func connectAI() {
        let window = settingsWindow.model
        let runner = AIRunner(
            provider: { [ai] in ai.provider() },
            send: { [editor] in _ = try? await editor.send($0) },
            describe: { [settings] in (settings.aiChoice.rawValue, settings.aiChoice == .claude ? settings.claudeModel : nil) },
            hosted: { [settings] in settings.runModel },
            named: { [model] run in await model.namedModel(for: run) },
            priced: { [settings] name in CommandModels.rates(for: name, choice: settings.aiChoice) },
            log: AILog(file: aiLogFile),
            prepare: { [model] in await model.aiPreparation(for: $0) },
            saved: { [model] in await model.savedCommand($0) }
        )
        window.onSemanticChange = { [model] on in Task { await model.setSemanticSearch(on) } }
        window.onCompleteChange = { [weak self] on in
            self?.settings.completeAsYouType = on
            Task { await self?.sendAIState() }
        }
        window.onShowAILog = { [aiLogFile] in
            if let aiLogFile { NSWorkspace.shared.activateFileViewerSelecting([aiLogFile]) }
        }
        editor.onPageGone = { Task { await runner.pageGone() } }
        editor.onAIPrepare = { [model] in await model.aiPreparation().reply }
        editor.onAgentDone = { [model] ids in Task { await model.finishProposals(ids) } }
        editor.onDependsRead = { [model] in await model.needsReview() }
        editor.onAskRead = { [model] in await model.askNotes($0) }
        editor.onAcrossRead = { [model] in await model.readAcross($0) }
        editor.onAcrossApply = { [model] in await model.applyAcross($0) }
        editor.onAcrossUndo = { [model] in await model.undoAcross() }
        editor.onAIRun = { run in Task { await runner.run(run) } }
        // An isolated run, the e2e suite among them, keeps its chats in a temp folder of its own (M41.3).
        let chatStore = ChatStore(folder: isolated ? FileManager.default.temporaryDirectory.appendingPathComponent("margin-\(getpid())/Chats") : ChatStore.standardFolder)
        let chats = ChatRunner(
            provider: { [ai] in ai.provider() },
            send: { [editor] in _ = try? await editor.send($0) },
            store: chatStore,
            onDevice: { [settings] in settings.windowsChat },
            prepare: { [model] note, adds in await model.chatPreparation(note: note, adds: adds) },
            passages: { [model] turn in await model.chatPassages(for: turn) },
            notesTools: { [model] _ in await model.notesToolbox() },
            searches: { [settings] in settings.aiChoice == .claude },
            toolbox: { [settings] in settings.mcpServers.isEmpty ? nil : MCPToolbox(servers: settings.mcpServers) },
            log: AILog(file: aiLogFile),
            describe: { [settings] in
                settings.aiChoice == .claude
                    ? (settings.aiChoice.rawValue, settings.claudeModel.rawValue, AIPrices.rates(for: settings.claudeModel))
                    : (settings.aiChoice.rawValue, settings.runModel?.model, settings.runModel?.rates)
            }
        )
        editor.onChatSend = { turn in Task { await chats.send(turn) } }
        editor.onChatToolAnswer = { answer in Task { chats.answer(answer) } }
        editor.onChatClose = { close in Task { await chats.close(close.chat) } }
        window.onServersChange = { [weak self] servers in self?.settings.mcpServers = servers }
        editor.onChatList = { ChatList(chats: chatStore.recent(limit: 20).map { ChatEntry(id: $0.id.uuidString, title: $0.title) }) }
        editor.onChatOpen = { id in ChatOpened(turns: UUID(uuidString: id).flatMap { try? chatStore.load($0) }?.turns ?? []) }
        editor.onChatAdd = { [model] add in ChatAdded(rows: await model.chatAdditions(add.paths).rows) }
        // M50.7: All notes searches with the chat's last questions, read from its saved turns.
        editor.onChatFind = { [model] find in
            let earlier = (UUID(uuidString: find.chat).flatMap { try? chatStore.load($0) }?.turns ?? []).filter { $0.role == .user }.map(\.text)
            return ChatFound(passages: await model.chatFind(find.question, earlier: earlier, excluding: find.excluding ?? []), count: await model.chatCount(find.question), reads: await model.chatReads())
        }
        editor.onRecognizeText = { [model] request in await model.recognizeText(note: request.id, path: request.path) }
        model.aiProvider = { [ai] in ai.provider() }
        model.aiLog = AILog(file: aiLogFile)
        editor.onImageToDescribe = { [model] request in await model.imageToDescribe(note: request.id, path: request.path) }
        editor.onAIComplete = { [model] request in await model.complete(note: request.id, text: request.text, heading: request.heading) }
        editor.onDescribeImage = { [model] request in await model.describeImage(note: request.id, path: request.path) }
        editor.onChatSave = { [model] id in await model.saveChat(UUID(uuidString: id).flatMap { try? chatStore.load($0) }) }
        editor.onAICancel = { cancel in Task { await runner.cancel(cancel) } }
        window.onAIChange = { [weak self] choice in
            self?.settings.aiChoice = choice
            self?.showAI()
            Task { [weak self] in await self?.model.aiChoiceChanged() }
            Task { [weak self] in await self?.sendAIState() }
        }
        window.onClaudeModelChange = { [weak self] model in
            self?.settings.claudeModel = model
            Task { [weak self] in await self?.sendAIState() }
        }
        window.onHostedModelChange = { [weak self] model in
            guard let self else { return }
            if let service = settings.aiChoice.hosted {
                settings.setModel(model, for: service)
            } else if settings.aiChoice == .local {
                settings.localModel = model
            }
            showAI()
            Task { [weak self] in await self?.sendAIState() }
        }
        window.onLocalServerChange = { [weak self] server in
            self?.settings.localServer = server
            self?.showAI()
        }
        window.onLocalPortChange = { [weak self] port in
            self?.settings.localPort = port
            self?.showAI()
        }
        window.onSaveKey = { [weak self] key in
            do {
                try self?.ai.saveKey(key)
            } catch {
                Self.aiLog.error("could not save the API key: \(String(describing: error), privacy: .public)")
                self?.showAI(problem: "Margin could not save the key in your Keychain.")
                return
            }
            self?.showAI()
        }
        window.onRemoveKey = { [weak self] in
            do {
                try self?.ai.removeKey()
            } catch {
                Self.aiLog.error("could not remove the API key: \(String(describing: error), privacy: .public)")
            }
            self?.showAI()
        }
    }

    private func sendAIState() async {
        _ = try? await editor.send(.setAI(.state(choice: settings.aiChoice, model: settings.claudeModel, hostedModel: settings.aiChoice.hosted.map { settings.model(for: $0) } ?? "", complete: settings.completeAsYouType)))
        // A reloaded page starts with it off, so the menu's check mark would lie.
        _ = try? await editor.send(.showAuthorship(ShowAuthorship(shown: showsAuthorship)))
        await model.sendSavedCommands()
        await model.sendProposals()
    }

    /// Reads the Keychain only with Claude or a hosted provider chosen, so Off touches no AI code. With a
    /// hosted provider and its key, it asks `/models` which models to offer (M41.15).
    private func showAI(problem: String? = nil) {
        Task { [weak self] in
            guard let self else { return }
            let service = settings.aiChoice.hosted
            let hasKey = (settings.aiChoice == .claude || service != nil) && ai.hasKey
            let sentence = if let problem { problem } else { await ai.availabilitySentence() }
            let models = service == nil && settings.aiChoice != .local ? [] : await ai.models()
            let chosen = service.map { $0.priced(settings.model(for: $0)).model } ?? settings.localModel
            settingsWindow.model.show(ai: settings.aiChoice, model: settings.claudeModel, hostedModel: chosen, hostedModels: models, hasKey: hasKey, sentence: sentence)
            settingsWindow.model.show(localServer: settings.localServer, port: settings.localPort)
            settingsWindow.model.show(servers: settings.mcpServers)
        }
    }

    private func show(_ keys: ResolvedKeys, problem: String?) {
        if let menu = NSApp.mainMenu { NativeCommands.apply(keys, to: menu) }
        keyLabels = KeyLabels(keys)
        panel.editorHeader.showKeys(keyLabels)
        list.footer.showKeys(keyLabels)
        list.rowKeys = keyLabels
        if let fullScreen = keys.commands.first(where: { $0.id == "native.toggleFullScreen" }) { panel.fullScreenChords = fullScreen.keys }
        settingsWindow.model.show(shortcuts: keys, problem: problem)
        showNoteMenu()
    }

    /// The header's ⋯ menu as Settings' Note menu keeps it, with each added command's palette title.
    private func showNoteMenu() {
        panel.editorHeader.show(menu: NoteMenu.entries(settings.noteMenu, commands: settingsWindow.model.shortcuts.commands))
    }

    /// ⇧⌘P: the page's field needs the keyboard, so the web view takes it first.
    @objc func showPalette(_ sender: Any?) {
        guard panel.isOpen else { return }
        Task { [panel, editor] in await panel.showPalette(editor.webView) { _ = try await editor.send(.showPalette) } }
    }

    @objc func biggerText(_ sender: Any?) {
        changeFontSize(.bigger)
    }

    @objc func smallerText(_ sender: Any?) {
        changeFontSize(.smaller)
    }

    @objc func actualSizeText(_ sender: Any?) {
        changeFontSize(.reset)
    }

    /// ⌘D, which Settings shows too. The panel hides its note list in Focus Mode (M17.1).
    @objc func toggleFocusMode(_ sender: Any?) {
        Task { [model, settings, settingsWindow, panel] in
            await model.toggleFocusMode()
            settingsWindow.model.show(editor: settings.editor)
            panel.setFocusMode(settings.focusMode)
        }
    }

    /// ⌥⌘T, which Settings shows too (M17.2).
    @objc func toggleTypewriter(_ sender: Any?) {
        Task { [model, settings, settingsWindow] in
            await model.toggleTypewriter()
            settingsWindow.model.show(editor: settings.editor)
        }
    }

    /// ⌘⇧M, which Settings shows too.
    @objc func toggleEditWithoutMarks(_ sender: Any?) {
        Task { [model, settings, settingsWindow] in
            await model.toggleEditWithoutMarks()
            settingsWindow.model.show(editor: settings.editor)
        }
    }

    @objc func toggleHideSyntax(_ sender: Any?) {
        Task { [model, settings, settingsWindow] in
            await model.toggleHideSyntax()
            settingsWindow.model.show(editor: settings.editor)
        }
    }

    /// ⌘+, ⌘- and ⌘0, which Settings shows too.
    private func changeFontSize(_ change: AppModel.FontSizeChange) {
        Task { [model, settings, settingsWindow] in
            await model.changeFontSize(change)
            settingsWindow.model.show(editor: settings.editor)
        }
    }

    @objc func showEditor(_ sender: Any?) {
        Task { await model.setMode(.edit) }
    }

    @objc func showEditorAndPreview(_ sender: Any?) {
        Task { await model.setMode(.split) }
    }

    @objc func showPreview(_ sender: Any?) {
        Task { await model.setMode(.preview) }
    }

    @objc func focusSearch(_ sender: Any?) {
        if panel.isOpen { panel.focusSearch() }
    }

    @objc func createFromSearch(_ sender: Any?) {
        if panel.isOpen { list.createFromSearch(panel.searchField.stringValue) }
    }

    /// About Margin, with the version and the commit it was built from (M39.F3).
    /// The panel floats above other windows, so an unpinned one closes, as for Settings.
    @objc func showAbout(_ sender: Any?) {
        if panel.isOpen, !panel.isPinned { panel.close() }
        NSApp.activate()
        NSApp.orderFrontStandardAboutPanel(options: AboutPanel.options(info: Bundle.main.infoDictionary ?? [:]))
    }

    /// Check for Updates… and the Update button open Sparkle's window (M39.8).
    @objc func checkForUpdates(_ sender: Any?) {
        updates.checkForUpdates(sender)
    }

    /// Margin Help (M39.3). The panel floats above other windows, so an unpinned one closes, as for Settings.
    @objc func showHelp(_ sender: Any?) {
        showHelp(at: nil)
    }

    func showHelp(at slug: String?) {
        if panel.isOpen, !panel.isPinned { panel.close() }
        help.show(slug)
    }

    /// Open Schema Settings (M39.4): the folder's `.margin/schema.json` in a sheet over the panel.
    @objc func openSchemaSettings(_ sender: Any?) {
        Task { @MainActor [model, panel, editor] in
            do {
                let text = try await model.schemaSettings()
                if !panel.isOpen { panel.open() }
                guard let edited = await SchemaSettingsSheet.ask(text, over: panel.panel) else { return }
                try await model.saveSchemaSettings(edited)
            } catch {
                _ = try? await editor.send(.notice(Notice(text: error.localizedDescription)))
            }
        }
    }

    @objc func openNotesFolder(_ sender: Any?) {
        model.openNotesFolder()
    }

    @objc func toggleLaunchAtLogin(_ sender: Any?) {
        setLaunchAtLogin(!loginItem.isEnabled)
    }

    private func setLaunchAtLogin(_ on: Bool) {
        settingsWindow.model.launchAtLoginProblem = nil
        do {
            try loginItem.setEnabled(on)
            settingsWindow.model.launchAtLoginProblem = LoginItemDefault.sentence(for: loginItem)
        } catch {
            settingsWindow.model.launchAtLoginProblem = error.localizedDescription
            Logger(subsystem: "com.tayler.margin", category: "login").error("could not turn launch at login \(on ? "on" : "off", privacy: .public): \(String(describing: error), privacy: .public)")
        }
        settingsWindow.model.show(launchAtLogin: loginItem.isEnabled || loginItem.awaitsApproval)
    }

    /// Browse Backups… in the status item's menu (M24.271): the panel opens on the page's list.
    @objc func browseBackups(_ sender: Any?) {
        if !panel.isOpen { panel.open() }
        Task { _ = try? await editor.send(.runCommand(RunCommand(name: "editor.browseBackups"))) }
    }

    /// Back Up Now in the status item's menu (M24.27).
    @objc func backUpNow(_ sender: Any?) {
        Task { await model.backUpNow() }
    }

    @objc func browseSnapshots(_ sender: Any?) {
        let folder = model.snapshotsRoot
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        NSWorkspace.shared.open(folder)
    }

    /// Flushes the open note before quitting, so text typed just before ⌘Q reaches disk.
    /// Quit waits for the open note's text to reach disk. When it cannot, Margin asks first.
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        Task { [model] in
            switch await model.prepareToQuit() {
            case .quit:
                NSApp.reply(toApplicationShouldTerminate: true)
            case .ask(let reason):
                NSApp.activate()
                let alert = NSAlert()
                alert.messageText = "Quit without saving?"
                alert.informativeText = reason
                alert.addButton(withTitle: "Cancel")
                alert.addButton(withTitle: "Quit Anyway")
                NSApp.reply(toApplicationShouldTerminate: alert.runModal() == .alertSecondButtonReturn)
            }
        }
        return .terminateLater
    }
}

extension AppDelegate: NSMenuItemValidation {
    /// Move to Trash works only from the list or the search field, so ⌘⌫ with the preview
    /// focused trashes nothing.
    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        if menuItem.action == #selector(toggleLaunchAtLogin(_:)) { menuItem.state = loginItem.isEnabled ? .on : .off }
        if menuItem.action == #selector(toggleHideSyntax(_:)) { menuItem.state = settings.hideSyntax ? .on : .off }
        if menuItem.action == #selector(toggleEditWithoutMarks(_:)) {
            menuItem.state = settings.editWithoutMarks ? .on : .off
            // It takes hidden syntax a step further, so it waits on it.
            return settings.hideSyntax
        }
        if menuItem.action == #selector(openSchemaSettings(_:)) { return model.folder != nil }
        if menuItem.action == #selector(toggleFocusMode(_:)) { menuItem.state = settings.focusMode ? .on : .off }
        if menuItem.action == #selector(toggleTypewriter(_:)) { menuItem.state = settings.typewriter ? .on : .off }
        if menuItem.action == #selector(toggleAuthorship(_:)) { menuItem.state = showsAuthorship ? .on : .off }
        if menuItem.action == #selector(encryptNote(_:)) { return model.openNote.map(AppModel.encrypts) == true }
        if menuItem.action == #selector(decryptNote(_:)) { return model.openNote?.isEncrypted == true }
        if menuItem.action == #selector(encryptFolder(_:)) { return model.folderToEncrypt != nil }
        if menuItem.action == #selector(lockEncryptedNotes(_:)) { return model.encryptedNotesUnlocked }
        if menuItem.action == #selector(togglePinNote(_:)) {
            let id = list.selectedNote ?? model.openNote
            menuItem.title = id.map(model.pinned.contains) == true ? "Unpin Note" : "Pin Note"
            return id != nil
        }
        // Both belong to the list and the search field, and the editor has its own ⌘⌫ and ⌘↩.
        let fieldOnly = [#selector(trashNote(_:)), #selector(createFromSearch(_:))]
        return !fieldOnly.contains(menuItem.action ?? #selector(trashNote(_:))) || (panel.isOpen && panel.listOrSearchHasFocus)
    }
}

#if DEBUG
/// A trash for test runs that moves notes into a folder of their own, never into the user's Trash.
enum NoteStoreTrash {
    static func into(_ folder: URL) -> @Sendable (URL) throws -> URL {
        { url in
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let target = folder.appendingPathComponent("\(UUID().uuidString) \(url.lastPathComponent)")
            try FileManager.default.moveItem(at: url, to: target)
            return target
        }
    }
}
#endif
