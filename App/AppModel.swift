import AppKit
import CryptoKit
import Foundation
import ImageIO
import KeyboardShortcuts
import OSLog

private let log = Logger(subsystem: "com.tayler.margin", category: "model")

/// Holds the notes folder, its notes, and the open note, and asks the editor to show it.
@MainActor final class AppModel {
    private let editor: any EditorChannel
    private let settings: AppSettings
    private(set) var store: NoteStore?
    /// The notes folder in use.
    private(set) var folder: URL?
    private(set) var notes: [NoteMeta] = []
    private(set) var openNote: NoteID?
    /// The open note's file is gone from disk. The page keeps the text until the next save.
    private var openNoteDeleted = false
    /// The open note's name before a rename Margin followed, for a save the page posted under it.
    private var movedFrom: NoteID?
    /// The open note is still in iCloud. It opens with its text once the file arrives.
    private var downloading: NoteID?
    /// Looks for the note in `downloading` each `downloadCheck`, since a dataless file fills in
    /// where it is and may bring no folder event.
    private var downloadWatch: Task<Void, Never>?
    /// The clock conflict copies are named by, so tests can fix it.
    var now: () -> Date = Date.init
    /// Asks iCloud Drive to download a file. Real iCloud is not there in tests, so they replace it.
    var startDownload: @Sendable (URL) throws -> Void = { try FileManager.default.startDownloadingUbiquitousItem(at: $0) }
    /// Whether a file is still in iCloud. Tests replace it, since only iCloud makes one.
    var isDataless: @Sendable (URL) -> Bool = NoteStore.isDataless
    /// How often Margin looks for a note it is waiting on iCloud for.
    var downloadCheck: Duration = .seconds(1)
    /// Counts openings. A save carries the epoch of the opening it came from.
    private(set) var epoch = 0
    private(set) var snapshotsRoot = SnapshotStore.standardRoot
    /// Where each notes folder's snapshot folder goes. Under XCTest it is a temporary folder, so a
    /// test that opens a folder never writes or prunes the user's (M24.395).
    var snapshotsBase = AppModel.testRoot.map { $0.appendingPathComponent("Snapshots") } ?? SnapshotStore.standardRoot
    /// A run with its own notes folder keeps snapshots inside it instead.
    private var snapshotsOverride: URL?
    /// Where each notes folder's backups go (M24.27), in a temporary folder under XCTest too.
    var backupsBase = AppModel.testRoot.map { $0.appendingPathComponent("Backups") } ?? BackupStore.standardBase

    #if DEBUG
    /// A folder of the test run's own, which AppDelegate.runsIsolated knows the run by too.
    private static let testRoot = ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] == nil ? nil : FileManager.default.temporaryDirectory.appendingPathComponent("Margin tests \(ProcessInfo.processInfo.processIdentifier)")
    #else
    private static let testRoot: URL? = nil
    #endif
    private(set) var backupsRoot = BackupStore.standardBase
    /// A run with its own notes folder keeps backups inside it instead.
    private var backupsOverride: URL?
    /// Whether opening a folder starts the hourly backups. The app turns it on, and tests leave it
    /// off, since XCTest keeps every test's model alive and its notes would reach the real backups.
    var schedulesBackups = false
    /// The wait before each backup, which tests replace.
    var backupSleep: @Sendable (Duration) async throws -> Void = { try await Task.sleep(for: $0) }
    private(set) var backupLoop: Task<Void, Never>?
    private var backups: BackupStore?
    let index = NoteIndex()
    /// Where pins are kept. In memory unless the app points it at pins.json.
    var pins = PinStore(file: nil)
    /// Saved layouts (M24.60), in memory until AppDelegate gives the file.
    var layouts = LayoutStore(file: nil)
    /// The notes folders chosen so far (M34.2), in memory until AppDelegate gives the file.
    var workspaces = WorkspaceStore(file: nil)

    var workspaceRows: [WorkspaceRow] { workspaces.rows(current: folder) }
    /// Runs after each change to the list, so Settings, the folder menu and the hotkeys show it (M34.F2).
    var onWorkspacesChanged: () -> Void = {}

    /// Checks which folders are gone, off the main thread, and tells the listeners when that changed.
    func refreshWorkspaces() async {
        if await workspaces.refreshPresence() { onWorkspacesChanged() }
    }

    @discardableResult func renameWorkspace(_ path: String, to name: String) -> Bool {
        let renamed = workspaces.rename(path, to: name)
        if renamed { onWorkspacesChanged() }
        return renamed
    }

    /// The open workspace's repositories (M36.4).
    var repositories: [Repository] { folder.map(workspaces.repositories(in:)) ?? [] }

    func addRepository(_ url: URL) -> String? {
        guard let folder else { return "Choose a notes folder first." }
        let problem = workspaces.addRepository(url, to: folder)
        if problem == nil { onWorkspacesChanged() }
        return problem
    }

    func removeRepository(named name: String) {
        guard let folder else { return }
        workspaces.removeRepository(named: name, from: folder)
        onWorkspacesChanged()
    }

    func repositoryList() -> RepositoryList {
        RepositoryList(repositories: repositories.map { RepositoryEntry(name: $0.name) })
    }

    /// Picks a file in a repository with the open panel, which AppDelegate gives. Tests replace it.
    var pickFile: @MainActor (URL) -> URL? = { _ in nil }

    /// The open panel can wander out of the repository, so the file it gives is checked as a link is.
    func pickRepoFile(_ request: PickRepoFile) -> RepoFilePicked {
        guard let repository = repositories.first(where: { $0.name == request.repository }) else { return RepoFilePicked(problem: "This workspace has no repository named \(request.repository).") }
        guard let picked = pickFile(URL(fileURLWithPath: repository.path, isDirectory: true)) else { return RepoFilePicked() }
        guard let root = RepositoryRead.real(repository.path), let file = RepositoryRead.real(picked.path), file.hasPrefix(root + "/") else { return RepoFilePicked(problem: "Margin reads only files inside \(repository.name).") }
        return RepoFilePicked(path: String(file.dropFirst(root.count + 1)))
    }

    /// A file's lines in a repository of the open workspace, with their hash, for a snippet (D50).
    func readRepoLines(_ request: ReadRepoLines) -> RepoLines {
        guard let repository = repositories.first(where: { $0.name == request.repository }) else { return RepoLines(problem: "This workspace has no repository named \(request.repository).") }
        guard let file = RepositoryRead.file(in: repository, path: request.path) else { return RepoLines(problem: "Margin reads only files inside \(repository.name).") }
        guard !RepositoryRead.isTooLarge(file) else { return RepoLines(problem: "\(request.path) is over 10 MB, so Margin does not read it.") }
        guard let text = RepositoryRead.text(of: file) else { return RepoLines(problem: "Margin cannot read \(request.path) as text.") }
        guard request.from <= request.to, let lines = RepositoryRead.lines(of: text, request.from...request.to) else { return RepoLines(problem: "\(request.path) has \(RepositoryRead.lineCount(of: text)) lines.") }
        return RepoLines(text: lines, sha: RepositoryRead.sha(lines))
    }

    /// Affected Docs… (D51): the snippets and `repo:` links of every note whose source changed or went.
    func affectedDocs() async -> AffectedDocs {
        guard let store else { return AffectedDocs(rows: []) }
        return AffectedDocs(rows: await AffectedScan.rows(among: notes, marked: Set(await index.notes(of: .repository)), store: store, repositories: repositories))
    }

    /// Opens a note from Affected Docs… with the caret at its snippet or link, found again by the line's
    /// text nearest the line it had, since lines move after the list was read.
    func openAffected(_ request: OpenAffected) async {
        guard let store, let meta = notes.first(where: { $0.id.relativePath == request.id }) else { return }
        let text = (try? await store.peek(meta.id))?.text ?? ""
        let offset = SnippetScan.offset(of: request.text, near: request.line, in: text)
        await open(meta.id, at: offset)
        if offset == nil { _ = try? await editor.send(.notice(Notice(text: "That line is no longer in \(meta.title)."))) }
    }

    /// What a `repo:` link asks Launch Services (M36.F1). Tests give stand-ins.
    var launchServices = LaunchServices.system

    /// Opens a file in one app. Tests replace it.
    var openWith: @MainActor (URL, URL) -> Void = { file, app in NSWorkspace.shared.open([file], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration()) }

    /// Opens a `repo:` link's file, and nothing outside the repository. A file a repository holds
    /// came from someone else and macOS has not quarantined it, so what would run shows in Finder (M36.F1).
    private func openRepoLink(_ target: String) async {
        guard let reference = RepositoryReference(parsing: target), let repository = repositories.first(where: { $0.name == reference.repository }), let file = RepositoryRead.file(in: repository, path: reference.path) else {
            log.notice("a repo link went nowhere")
            return
        }
        switch RepoOpen.opening(file, apps: launchServices) {
        case .open(let app):
            openWith(file, app)
        case .reveal:
            reveal(file)
            _ = try? await editor.send(.notice(Notice(text: "Margin shows \(file.lastPathComponent) in Finder, since opening it could run it.")))
        }
    }

    /// Runs code blocks (M35.3). Tests give it limits of their own.
    var codeRunner = CodeRunner()

    /// Runs a code block's text for the page, which names the run and its runner (M35.3).
    func runCode(_ request: RunCode) async -> CodeReply {
        guard let language = CodeLanguage(rawValue: request.language) else { return CodeReply(problem: "Margin runs Python, JavaScript, shell and Swift blocks.") }
        do {
            let out = try await codeRunner.run(request.text, in: language, run: request.run)
            return CodeReply(stdout: out.stdout, stderr: out.stderr, status: out.status, stopped: out.stoppedBy, stdoutCut: out.stdoutCut, stderrCut: out.stderrCut, ms: out.milliseconds)
        } catch let missing as CodeRunner.Missing {
            return CodeReply(problem: missing.sentence)
        } catch let busy as CodeRunner.Busy {
            return CodeReply(problem: busy.sentence)
        } catch {
            log.error("could not run a \(language.rawValue, privacy: .public) block: \(String(describing: error), privacy: .public)")
            return CodeReply(problem: "Margin could not run this.")
        }
    }

    func stopCode(_ request: StopCode) async {
        await codeRunner.stop(request.run)
    }

    /// Saves the open note, opens the workspace's folder and the note last open there, and answers
    /// with why it did not (M34.3).
    func switchWorkspace(_ path: String) async -> String? {
        // A switch asked for during another waits for it, so the one asked for last wins (M34.F1).
        let previous = switching
        let next = Task { @MainActor [weak self] () -> String? in
            _ = await previous?.value
            return await self?.switchNow(path)
        }
        switching = next
        return await next.value
    }

    private var switching: Task<String?, Never>?

    private func switchNow(_ path: String) async -> String? {
        let place = (path as NSString).abbreviatingWithTildeInPath
        guard let row = workspaceRows.first(where: { $0.path == path }) else { return "Margin has no workspace at \(place)." }
        if row.current { return nil }
        // choose() makes a folder that is not there, which would put an empty one where a drive's was.
        guard await workspaces.isPresent(path) else {
            await refreshWorkspaces()
            return "Margin can't find \(row.name). Connect its drive, or remove it in Settings."
        }
        let here = workspaceRows.first(where: \.current)?.name ?? folder?.lastPathComponent ?? "this workspace"
        do {
            try await choose(URL(fileURLWithPath: path, isDirectory: true), remember: true)
            return nil
        } catch FolderSwitchError.unsaved {
            return "The open note's changes could not be saved, so Margin stayed in \(here)."
        } catch {
            return NotesFolderProblem.sentence(for: error, folder: URL(fileURLWithPath: path, isDirectory: true))
        }
    }

    /// Sets or clears a workspace's hotkey, refusing one the panel's hotkey or another workspace has (M34.4).
    func setWorkspaceHotkey(_ shortcut: KeyboardShortcuts.Shortcut?, for path: String) -> String? {
        let problem = workspaces.setHotkey(shortcut, for: path, panel: settings.hotkey)
        if problem == nil { onWorkspacesChanged() }
        return problem
    }

    /// Keeps the open folder, which would join the list again on the next launch.
    @discardableResult func removeWorkspace(_ path: String) -> Bool {
        guard path != folder.map(WorkspaceStore.path) else { return false }
        workspaces.remove(path)
        onWorkspacesChanged()
        return true
    }
    /// The panel's part of a layout, and the way to put one back, which AppDelegate gives.
    var panelLayout: () -> PanelLayout = { PanelLayout(listShown: true, foldersShown: false, width: 760, height: 540) }
    var applyPanelLayout: (PanelLayout) -> Void = { _ in }
    /// The open folder's pinned notes, which an empty search lists first.
    private(set) var pinned: [NoteID] = []
    /// Each pinned note's inode, so a move outside Margin keeps its pin. A save replaces the file,
    /// which changes its inode, so saves and outside changes read it again. A path with no file
    /// keeps the inode it had, since a note in the middle of a move is found by that inode.
    private var pinInodes: [NoteID: Int] = [:]
    /// keybindings.json. Nil in tests and isolated runs, which keep the default keys.
    var bindingsFile: URL?
    /// What every command really has after a read of the file, and why the file was not used.
    var onKeysResolved: ((ResolvedKeys, String?) -> Void)?
    /// What agents did lately, newest last.
    var agentEvents: [AgentEvent] = []
    /// What agents asked for, waiting for the user.
    var agentProposals: [AgentProposal] = []
    /// Moves on when the folder changes or Agents turns off, so a tool call that ends after either queues nothing (M29-P3-6).
    var agentEpoch = 0
    var nextProposal = 1
    /// What the queue may hold, counting each note's text twice as a proposal does.
    var proposalByteLimit = 64 * 1_048_576

    func sendProposals() async {
        _ = try? await editor.send(.agentProposals(AgentProposals(list: agentProposals)))
    }

    /// The user has dealt with these, by applying them or rejecting them.
    func finishProposals(_ ids: [Int]) async {
        agentProposals.removeAll { ids.contains($0.id) }
        await sendProposals()
    }

    /// Where agents connect. Tests point it at a folder of their own.
    var agentSocket = URL.applicationSupportDirectory.appendingPathComponent("Margin/agent.sock").path
    private var agents: AgentServer?
    private(set) var agentProblem: String?
    /// Hands Settings the event list after each call.
    var onAgentEvents: @MainActor ([AgentEvent]) -> Void = { _ in }

    /// Opens or closes the socket. It exists only while Agents is on (SPEC "Agents").
    func setAgents(_ on: Bool) {
        settings.agentsEnabled = on
        if !on { agentEpoch += 1 }
        agents?.stop()
        agents = nil
        agentProblem = nil
        guard on else { return }
        try? FileManager.default.createDirectory(at: URL(fileURLWithPath: agentSocket).deletingLastPathComponent(), withIntermediateDirectories: true)
        let tools = AppAgentTools(model: self)
        let server = AgentServer(path: agentSocket) { line, session in await AgentRPC.answer(line, session: session, tools: tools) }
        do {
            try server.start()
            agents = server
        } catch {
            log.error("could not open the agent socket: \(String(describing: error), privacy: .public)")
            agentProblem = "Margin could not open its agent socket, so no agent can connect."
        }
    }

    /// Closes the socket at quit, which leaves the setting as it was.
    func closeAgents() {
        agents?.stop()
        agents = nil
    }

    /// What turns text into vectors, and where the vectors live. Tests replace both.
    var semanticEmbedder: (any TextEmbedder)?
    var semanticFile: URL?
    private(set) var semanticBuild: Task<Void, Never>?
    private var semantic: SemanticIndex?
    private var semanticPassages: [NoteID: String] = [:]

    func semanticSnippet(_ id: NoteID) -> String? { semanticPassages[id] }
    /// Where the section store lives (M50.3). Nil keeps none, so a test that sets no folder writes nothing.
    var retrievalFolder: URL?
    private(set) var sectionBuild: Task<Void, Never>?
    /// The second fill, which reads linked PDFs' scanned pages with Vision after the first (M50.F3).
    private(set) var sectionScan: Task<Void, Never>?
    private var scanSwitch = PDFScanSwitch()
    private var sectionStore: SectionStore?

    func storedSections() async -> [SectionStore.Section] {
        await sectionStore?.sections() ?? []
    }

    /// Settings chose another provider. Off deletes every section store, since with Off no AI code runs
    /// and nothing should keep a copy for it.
    func aiChoiceChanged() async {
        guard settings.aiChoice == .off else {
            if sectionStore == nil { startSectionStore() }
            return
        }
        sectionBuild?.cancel()
        await sectionBuild?.value
        sectionBuild = nil
        sectionScan?.cancel()
        await sectionScan?.value
        sectionScan = nil
        await sectionStore?.close()
        sectionStore = nil
        if let retrievalFolder { SectionStore.deleteFiles(in: retrievalFolder) }
    }

    /// Fills the section store from what the folder's rules let into AI, at low priority, while AI
    /// is on. A rerun after the rules change purges what they now keep out before reading a note.
    private func startSectionStore() {
        guard settings.aiChoice != .off, let retrievalFolder, let folder, let store else { return }
        let file = retrievalFolder.appendingPathComponent(Self.folderKey(folder) + ".sqlite")
        let existing = sectionStore
        let ids = notes.filter { !$0.isPlaceholder }.map(\.id)
        let attachments = linkedPDFs(root: folder)
        let previous = sectionBuild
        previous?.cancel()
        // A scan pass reads the rules it began with, so it stops before a new fill purges by the rules now.
        let scanning = sectionScan
        scanning?.cancel()
        sectionBuild = Task.detached(priority: .utility) { [weak self] in
            await previous?.value
            await scanning?.value
            if Task.isCancelled { return }
            var opened: SectionStore?
            if existing == nil {
                do {
                    opened = try SectionStore(file: file, attachments: attachments)
                } catch {
                    log.error("could not open the section store: \(String(describing: error), privacy: .public)")
                    return
                }
            }
            guard let sections = await self?.adopt(existing ?? opened, for: folder) else { return }
            let rules = AIWorkspace.read(root: folder)
            await sections.fill(ids, rules: rules) { id in (try? await store.peek(id))?.text }
            await self?.scanLater(sections, ids: ids, folder: folder, store: store)
        }
    }

    /// After the first fill, a second at background priority reads linked PDFs' scanned pages with
    /// Vision, so a question waits only for the first (M50.F3).
    private func scanLater(_ sections: SectionStore, ids: [NoteID], folder: URL, store: NoteStore) {
        guard !scanSwitch.on, scanSwitch.needed, self.folder == folder else { return }
        let scanning = scanSwitch
        sectionScan = Task.detached(priority: .background) {
            scanning.on = true
            if Task.isCancelled { return }
            await sections.fill(ids, rules: AIWorkspace.read(root: folder)) { id in (try? await store.peek(id))?.text }
        }
    }

    /// The pages of each PDF a note links, from inside the notes folder and already downloaded, read
    /// once a file and kept while its size and date stay the same (M50.11).
    private func linkedPDFs(root: URL) -> SectionStore.Attachments {
        let index = index
        let isDataless = isDataless
        let pages = LinkedPDFPages()
        let scanning = scanSwitch
        return { note, text, rules in
            let folder = root.standardizedFileURL.resolvingSymlinksInPath().path
            var found: [SectionStore.Attachment] = []
            var seen = Set<String>()
            for (_, target) in await index.resolvedLinks(in: text, of: note) {
                // M50.F2: a PDF in a folder the rules exclude stays out, as a note there would.
                guard case .file(let path) = target, path.lowercased().hasSuffix(".pdf"), seen.insert(path).inserted, rules.refusal(note: NoteID(relativePath: path), text: "") == nil else { continue }
                let file = root.appendingPathComponent(path).standardizedFileURL
                guard file.resolvingSymlinksInPath().path.hasPrefix(folder + "/"), !isDataless(file),
                      let values = try? file.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey]), let size = values.fileSize else { continue }
                let scan = scanning.on
                let stamp = "\(values.contentModificationDate?.timeIntervalSince1970 ?? 0):\(size)\(scan ? ":scan" : "")"
                let read = await pages.read(file, stamp: stamp, scan: scan)
                if !scan, read.contains("") { scanning.needed = true }
                for (at, text) in read.enumerated() {
                    found.append(SectionStore.Attachment(name: file.lastPathComponent, page: at + 1, text: text, stamp: stamp))
                }
            }
            return found
        }
    }

    /// The store a build fills: the one already open for this folder, or the one the build opened.
    /// None after a folder switch or with AI turned off since the build started.
    private func adopt(_ opened: SectionStore?, for folder: URL) -> SectionStore? {
        guard self.folder == folder, settings.aiChoice != .off else { return nil }
        if let sectionStore { return sectionStore }
        sectionStore = opened
        return opened
    }

    private func refreshSections(gone: Set<NoteID>, updated: [NoteStore.IndexableNote]) async {
        guard let sectionStore, let folder else { return }
        await sectionStore.remove(Array(gone))
        guard !updated.isEmpty else { return }
        let rules = await Task.detached { AIWorkspace.read(root: folder) }.value
        for note in updated { await sectionStore.update(note.meta.id, text: note.text, rules: rules) }
    }

    /// The Related list's rows for the open note's section at the caret (M41.2).
    var related: [RelatedNote] = []
    var onRelatedChanged: (() -> Void)?

    /// The page sends the open note's section at the caret 500 ms after the caret moves to another
    /// one. A section that arrives after another note opened is dropped.
    func caretMoved(_ section: CaretSection) async {
        guard section.id == openNote else { return }
        caretSection = section
        let found = await relatedNotes(for: section)
        guard section.id == openNote else { return }
        related = found
        onRelatedChanged?()
    }

    /// Leaves out the open note, the notes it links, and notes kept out of AI. A note the rules
    /// keep out since the index was built is checked by its path here, before it can show.
    private func relatedNotes(for section: CaretSection) async -> [RelatedNote] {
        guard let semantic, let folder, let store, let note = try? await store.peek(section.id) else { return [] }
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        guard workspace.refusal(note: section.id, text: note.text) == nil else { return [] }
        var leavingOut: Set<NoteID> = [section.id]
        for (_, target) in await index.resolvedLinks(in: note.text, of: section.id) {
            switch target {
            case .note(let id), .heading(let id, _): leavingOut.insert(id)
            default: break
            }
        }
        let found = await semantic.related(to: section.text, leavingOut: leavingOut) { workspace.refusal(note: $0, text: "") == nil }
        let listed = notes.filter { !$0.isPlaceholder }
        let byID = Dictionary(listed.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let ids = listed.map(\.id)
        return found.compactMap { match in
            byID[match.note].map { RelatedNote(id: $0.id, title: $0.title, folder: $0.folder, snippet: match.snippet, link: RelatedLink.text(to: $0.id, heading: match.heading, among: ids)) }
        }
    }

    /// Link on a Related row: the page puts the wikilink at the caret, and the row goes, since the
    /// open note now links its note.
    func link(_ note: RelatedNote) async {
        guard let open = openNote else { return }
        _ = try? await editor.send(.insertText(InsertText(id: open, text: note.link)))
        related.removeAll { $0.id == note.id }
        onRelatedChanged?()
    }

    /// The last section the page sent, so the list fills once the index is read or built, which
    /// can finish after the page sent it.
    private var caretSection: CaretSection?

    private func refreshRelated() async {
        guard let caretSection, caretSection.id == openNote else { return }
        await caretMoved(caretSection)
    }

    private func clearRelated() {
        guard !related.isEmpty else { return }
        related = []
        onRelatedChanged?()
    }

    func setSemanticSearch(_ on: Bool) async {
        settings.semanticSearch = on
        if on {
            startSemanticIndex()
        } else {
            semanticBuild?.cancel()
            await semanticBuild?.value
            semanticBuild = nil
            await semantic?.clear()
            semantic = nil
            semanticPassages = [:]
            clearRelated()
        }
    }

    /// Fills the index in the background from what the folder's rules let through, at low priority,
    /// so typing and search never wait on it. Unchanged notes cost one hash.
    private func startSemanticIndex() {
        guard settings.semanticSearch, let folder, let store else { return }
        // A rerun keeps the index it has, so search never goes empty while the rules are applied again.
        let existing = semantic
        let index = existing ?? SemanticIndex(embedder: semanticEmbedder ?? ContextualEmbedder(), file: semanticFile ?? Self.semanticFile(for: folder))
        semantic = index
        let ids = notes.filter { !$0.isPlaceholder }.map(\.id)
        // A build stopped by a folder switch may still be saving, so the next waits for it, and one file never has two writers (M26-P3-3).
        let previous = semanticBuild
        previous?.cancel()
        semanticBuild = Task.detached(priority: .utility) { [weak self] in
            await previous?.value
            if existing == nil { await index.load() }
            let workspace = AIWorkspace.read(root: folder)
            // The path alone settles a kept-out folder, so those go before the first note is read.
            await index.keep(only: Set(ids.filter { workspace.refusal(note: $0, text: "") == nil }))
            await self?.refreshRelated()
            await index.beginBuild()
            for id in ids {
                if Task.isCancelled { return }
                guard let note = try? await store.peek(id) else { continue }
                if workspace.refusal(note: id, text: note.text) == nil { await index.add(id, text: note.text, fromBuild: true) } else { await index.remove(id) }
            }
            await index.save()
            await self?.refreshRelated()
        }
    }

    /// Names a folder's own files in Application Support.
    private static func folderKey(_ folder: URL) -> String {
        SHA256.hash(data: Data(folder.standardizedFileURL.path.utf8)).prefix(8).map { String(format: "%02x", $0) }.joined()
    }

    private static func semanticFile(for folder: URL) -> URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/Semantic/\(folderKey(folder)).plist")
    }

    private func refreshSemantic(_ id: NoteID, text: String) async {
        guard let semantic, let folder else { return }
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        if workspace.refusal(note: id, text: text) == nil { await semantic.add(id, text: text) } else { await semantic.remove(id) }
    }

    private var bindingsWatcher: FolderWatcher?
    /// What the last change across notes wrote, for its one undo.
    private var lastAcross: [AcrossUndo] = []
    /// The notes the last change across notes wrote, for one undo (M28.9).
    private var lastBulk: [NoteWriteRecord] = []
    /// Base cells' writes, newest last, at most 100. The count never restarts, so an edit number a
    /// page still holds after a folder switch can never name a write in the new folder.
    private var noteWrites: [(edit: Int, record: NoteWriteRecord)] = []
    private var lastNoteWrite = 0
    private var watchingBindings: Task<Void, Never>?
    /// Saved pins whose notes the folder has not listed. A scan can miss notes on a volume that
    /// lists late, so these stay in the file and come back with their notes.
    private var heldPins: [NoteID] = []

    func togglePin(_ id: NoteID) async {
        guard let store else { return }
        if let at = pinned.firstIndex(of: id) { pinned.remove(at: at) } else { pinned.append(id) }
        savePins()
        await rememberPinInodes(store)
        await search(query)
    }

    private func savePins() {
        if let folder { pins.set(pinned + heldPins, in: folder) }
    }

    private func rememberPinInodes(_ store: NoteStore) async {
        var inodes: [NoteID: Int] = [:]
        for id in pinned { inodes[id] = await store.inode(id) ?? pinInodes[id] }
        pinInodes = inodes
    }

    private func loadPins(for folder: URL, store: NoteStore) async {
        let listed = Set(notes.map(\.id))
        let saved = pins.pins(in: folder)
        pinned = saved.filter(listed.contains)
        heldPins = saved.filter { !listed.contains($0) }
        await rememberPinInodes(store)
    }

    private func refreshPinInodes(of notes: [NoteID], store: NoteStore) async {
        for id in notes where pinned.contains(id) {
            if let inode = await store.inode(id) { pinInodes[id] = inode }
        }
    }

    private func restoreHeldPins(store: NoteStore) async {
        let listed = Set(notes.map(\.id))
        let back = heldPins.filter(listed.contains)
        guard !back.isEmpty else { return }
        heldPins.removeAll(where: back.contains)
        pinned += back
        await rememberPinInodes(store)
    }

    /// A pinned note whose path went away keeps its pin at the path its inode turned up at, and
    /// loses it otherwise, as when it went to the Trash. A move's two paths can arrive in separate
    /// batches, so the whole folder is the last place it looks.
    private func followPins(gone: Set<NoteID>, candidates: [NoteID], store: NoteStore) async {
        let lost = pinned.filter(gone.contains)
        guard !lost.isEmpty else { return }
        let everyNote = (try? await store.scan())?.map(\.id) ?? []
        for id in lost {
            var moved: NoteID?
            if let wanted = pinInodes[id] {
                for candidate in candidates + everyNote where await store.inode(candidate) == wanted {
                    moved = candidate
                    break
                }
            }
            if let moved, let at = pinned.firstIndex(of: id) { pinned[at] = moved } else { pinned.removeAll { $0 == id } }
        }
        savePins()
        await rememberPinInodes(store)
    }
    private var watcher: FolderWatcher?
    private var watching: Task<Void, Never>?
    /// What the search field holds, and the notes the list shows for it.
    private(set) var query = ""
    private(set) var results: [NoteMeta] = []
    private(set) var searchProblem: SearchProblem?
    /// Called whenever `results` changes.
    var onResultsChanged: (() -> Void)?
    /// Called after the editor shows a note.
    var onOpened: ((NoteID) -> Void)?
    /// How many times a note has reached the page. A launch command waits for the first, since a
    /// note that arrives after a command replaces the page's state and what the command opened.
    private(set) var notesShown = 0

    /// The awaits in a delivery where the user can open another note or switch folders.
    enum DeliveryStep: Sendable { case indexed, lookedForRename, readOutsideEdit, rescanned, folderScanned, saving, headingLinksRead, sectionLinksRead, linksRead, sealed }
    /// Runs at each DeliveryStep, so a test can act as the user there.
    var whileDelivering: (@MainActor (DeliveryStep) async -> Void)?

    private func reached(_ step: DeliveryStep) async {
        await whileDelivering?(step)
    }

    /// Filters the list. An empty query lists every note from the folder scan, most recently
    /// modified first, so the list fills before the index finishes. A search that a newer one
    /// overtook does not touch the results.
    /// The folder the list and search are scoped to, with the folders inside it. Nil scopes to
    /// every note. New notes go into it.
    private(set) var scope: String?

    /// Every folder that holds a note, with the folders above it, in Finder order.
    var folders: [String] {
        var all = Set<String>()
        for note in notes where !note.folder.isEmpty {
            var path = ""
            for part in note.folder.split(separator: "/") {
                path = path.isEmpty ? String(part) : path + "/" + part
                all.insert(path)
            }
        }
        return all.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    func setScope(_ folder: String?) async {
        scope = folder
        savedSearch = nil
        await search(query)
    }

    /// Each .base file, which the folder menu lists as a saved search, by title (M28.8).
    var savedSearches: [SavedSearch] {
        notes.filter { $0.id.relativePath.lowercased().hasSuffix(".base") }
            .map { SavedSearch(id: $0.id, title: $0.title) }
            .sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    /// The saved search the list is scoped to, in place of a folder.
    private(set) var savedSearch: NoteID?
    /// The notes the saved search matched at the last search.
    private var savedMatches: Set<NoteID>?
    /// The page's reading of the last base it read, kept while the base's text stays the same.
    private var savedFilter: (text: String, reply: BaseFilterReply)?

    func setSavedSearch(_ id: NoteID) async {
        scope = nil
        savedSearch = id
        await search(query)
    }

    /// Today as a base's filters read it.
    static func today() -> String {
        let format = DateFormatter()
        format.locale = Locale(identifier: "en_US_POSIX")
        format.dateFormat = "yyyy-MM-dd"
        return format.string(from: Date())
    }

    /// The notes the saved search's filter matches now. The page reads the base, as it holds Margin's
    /// one base parser, and a base it cannot read matches no note, as a base view shows none.
    private func savedSearchMatches() async -> Set<NoteID>? {
        guard let id = savedSearch else { return nil }
        guard let store, let note = try? await store.peek(id) else { return [] }
        let reply: BaseFilterReply
        if let kept = savedFilter, kept.text == note.text {
            reply = kept.reply
        } else {
            guard let read = try? await editor.send(.readBaseFilter(ReadBaseFilter(text: note.text))),
                  let decoded = try? decodeReply(BaseFilterReply.self, from: read) else { return [] }
            reply = decoded
            savedFilter = (note.text, decoded)
        }
        guard reply.problem == nil else { return [] }
        let rows = await index.evaluate(EvaluateBase(filter: reply.filter, columns: []), today: Self.today())
        return Set(rows.rows.map { NoteID(relativePath: $0.id) })
    }

    /// True once the folder's scan has filled `notes`, so an empty list means an empty folder.
    private(set) var notesListed = false

    /// How many notes the folder menu's scope holds, which the list footer counts the results against.
    var scopedTotal: Int { notes.reduce(0) { $0 + (inScope($1) ? 1 : 0) } }

    private func inScope(_ note: NoteMeta) -> Bool {
        if let savedMatches { return savedMatches.contains(note.id) }
        guard let scope else { return true }
        return note.folder == scope || note.folder.hasPrefix(scope + "/")
    }

    func search(_ text: String) async {
        query = text
        semanticPassages = [:]
        searchProblem = nil
        // A base that went away takes its saved search with it.
        if let savedSearch, !notes.contains(where: { $0.id == savedSearch }) { self.savedSearch = nil }
        let matches = await savedSearchMatches()
        guard query == text else { return }
        savedMatches = matches
        if text.hasPrefix("?"), text.count > 1, let semantic {
            let matches = await semantic.search(String(text.dropFirst()))
            guard query == text else { return }
            semanticPassages = Dictionary(matches.map { ($0.note, $0.snippet) }, uniquingKeysWith: { first, _ in first })
            let byID = Dictionary(notes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            results = matches.compactMap { byID[$0.note] }.filter { inScope($0) }
            onResultsChanged?()
            return
        }
        // A folder that went away takes its scope with it.
        if let scope, !folders.contains(scope) { self.scope = nil }
        let found = text.isEmpty ? SearchAnswer(notes: Self.pinnedFirst(Self.newestFirst(notes), pinned: Set(pinned)), problem: nil) : await index.searchReporting(text)
        guard query == text else { return }
        results = found.notes.filter { inScope($0) }
        searchProblem = found.problem
        onResultsChanged?()
    }

    private static func pinnedFirst(_ notes: [NoteMeta], pinned: Set<NoteID>) -> [NoteMeta] {
        notes.filter { pinned.contains($0.id) } + notes.filter { !pinned.contains($0.id) }
    }

    private static func newestFirst(_ notes: [NoteMeta]) -> [NoteMeta] {
        notes.sorted { a, b in a.modified != b.modified ? a.modified > b.modified : a.id.relativePath < b.id.relativePath }
    }

    /// Called when there is no notes folder yet, with the folder to suggest.
    var onNeedsFolder: ((URL) -> Void)?
    var onFolderReady: (() -> Void)?

    init(editor: any EditorChannel, settings: AppSettings) {
        self.editor = editor
        self.settings = settings
    }

    /// `askEvenIfSaved` always shows the folder question, suggesting `override` when there is
    /// one, so a first-run test never points at the real ~/Documents/Margin.
    func start(override: URL?, askEvenIfSaved: Bool) {
        if let override, askEvenIfSaved {
            snapshotsOverride = override.appendingPathComponent(".margin-snapshots", isDirectory: true)
            backupsOverride = override.appendingPathComponent(".margin-backups", isDirectory: true)
            onNeedsFolder?(override)
            return
        }
        let saved = askEvenIfSaved ? nil : settings.notesRootPath
        if let override {
            snapshotsOverride = override.appendingPathComponent(".margin-snapshots", isDirectory: true)
            backupsOverride = override.appendingPathComponent(".margin-backups", isDirectory: true)
        }
        switch NotesLocation.resolve(override: override, saved: saved, home: FileManager.default.homeDirectoryForCurrentUser) {
        case .folder(let folder): Task { await use(folder) }
        case .ask(let suggested): onNeedsFolder?(suggested)
        }
    }

    enum FolderSwitchError: LocalizedError {
        case unsaved
        var errorDescription: String? { "The open note's changes could not be saved, so Margin kept the current folder." }
    }

    /// Saves the open note, creates the folder if it is missing, checks that it can be read,
    /// remembers it unless `remember` is false, and opens it. A failure at any step leaves the
    /// current folder in place.
    func choose(_ folder: URL, remember: Bool) async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        _ = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        if store != nil, openNote != nil {
            if await flush()?.outcome == .failed { throw FolderSwitchError.unsaved }
            guard await closeForSwitch() else { throw FolderSwitchError.unsaved }
        }
        if remember { settings.notesRootPath = folder.path }
        await use(folder)
    }

    /// Closes the open note in the page in one step that returns any text typed since the flush,
    /// and writes it to the folder it belongs to. A failed write reopens the note and keeps the folder.
    private func closeForSwitch() async -> Bool {
        guard let id = openNote else { return true }
        // A page that does not answer may still hold text, so the folder stays (M10-P2-3).
        guard let answered = await within(.seconds(2), "closeDocument", { try await self.requestClose(id) }) else {
            log.error("kept \(id.relativePath, privacy: .public) open, because the editor did not answer the close before the folder switch")
            return false
        }
        guard let result = answered else { return true }
        let saved = await save(Save(id: result.id, epoch: result.epoch, version: result.version, text: result.text, authorship: result.authorship))
        guard saved.outcome != .failed else {
            log.error("kept \(id.relativePath, privacy: .public) open, because the text typed before the folder switch could not be saved")
            await reopen()
            return false
        }
        return true
    }

    private func requestClose(_ id: NoteID) async throws -> FlushResult? {
        guard let reply = try await editor.send(.closeDocument(CloseDocument(id: id))), !(reply is NSNull) else { return nil }
        return try decodeReply(FlushResult.self, from: reply)
    }

    /// Where this Mac keeps its key for encrypted notes, a stand-in under XCTest so no test reaches
    /// the Keychain (M42.31).
    var encryptionKeys: any EncryptionKeyStore = AppModel.testRoot == nil ? KeychainEncryptionKeys() : MemoryEncryptionKeys()

    /// The keys once they unlocked, this Mac's own first, until Lock Encrypted Notes (D60).
    private var unlockedKeys: [Age.Identity]?

    /// What an encrypted note held when Margin last read or wrote it, since each encryption gives
    /// new bytes and only the plaintext says whether a save changed anything.
    private struct Unsealed {
        let text: String
        let shape: TextShape
    }

    private var unsealed: [NoteID: Unsealed] = [:]

    static let encryptedRefusal = "This note is encrypted, so it stays out of AI."

    private func unlock() async throws -> [Age.Identity] {
        let keys = try await loadKeys(making: false)
        guard !keys.isEmpty else { throw EncryptionKeyMissing() }
        return keys
    }

    /// The key to encrypt with, this Mac's own, made the first time this Mac encrypts a note.
    private func keyForEncrypting() async throws -> Age.Identity {
        try await loadKeys(making: true)[0]
    }

    /// The read, or the first key's making, that callers at the same time share (M42.F1).
    private var keysLoading: (making: Bool, task: Task<[Age.Identity], any Error>)?

    /// The keys, read once however many callers ask at the same time, so one prompt serves them all
    /// and two first encryptions cannot each make a key, the second writing over the first.
    private func loadKeys(making: Bool) async throws -> [Age.Identity] {
        if let unlockedKeys, !unlockedKeys.isEmpty { return unlockedKeys }
        if let keysLoading, keysLoading.making || !making {
            let keys = try await keysLoading.task.value
            if !keys.isEmpty || !making { return keys }
        }
        let store = encryptionKeys
        let task = Task { () async throws -> [Age.Identity] in
            let keys = try await store.identities()
            return keys.isEmpty && making ? [try await store.make()] : keys
        }
        keysLoading = (making, task)
        defer { if keysLoading?.task == task { keysLoading = nil } }
        let keys = try await task.value
        if !keys.isEmpty { unlockedKeys = keys }
        return keys
    }

    private func unsealedNote(_ id: NoteID, in store: NoteStore) async throws -> LoadedNote {
        let sealed = try await store.readEncrypted(id)
        let decoded = TextCodec.decode(try Age.decrypt(sealed.data, with: try await unlock()))
        unsealed[id] = Unsealed(text: decoded.text, shape: decoded.shape)
        return LoadedNote(meta: sealed.meta, text: decoded.text, shape: decoded.shape, diskDigest: sealed.digest, readOnlyReason: decoded.readOnlyReason)
    }

    /// The editor's text for any note, through the key for an encrypted one.
    private func editorRead(_ id: NoteID, in store: NoteStore) async throws -> LoadedNote {
        id.isEncrypted ? try await unsealedNote(id, in: store) : try await store.read(id)
    }

    /// A save's write, sealed for this Mac's key when the note is encrypted.
    private func editorWrite(_ id: NoteID, text: String, version: Int, in store: NoteStore) async throws -> NoteStore.SaveOutcome {
        guard id.isEncrypted else { return try await store.write(id, text: text, version: version, at: now()) }
        let last = unsealed[id]
        if let last, text.utf8.elementsEqual(last.text.utf8) { return try await store.writeEncrypted(id, sealed: nil, version: version, at: now()) }
        guard let recipient = try await keyForEncrypting().recipient else { throw EncryptionKeyMissing() }
        let shape = last?.shape ?? TextShape(encoding: .utf8, hasBOM: false, lineEnding: .lf, endsWithNewline: true)
        let outcome = try await store.writeEncrypted(id, sealed: Age.encrypt(TextCodec.encode(text, as: shape), to: recipient), version: version, at: now())
        if case .written = outcome { unsealed[id] = Unsealed(text: text, shape: shape) }
        return outcome
    }

    /// Why an encrypted note did not open, or did not change, in a sentence for the notice.
    private func sealProblem(_ error: any Error, _ id: NoteID, doing verb: String) -> String {
        let name = Self.title(of: id)
        if error is ChangedMeanwhile { return "\"\(name)\" changed on disk meanwhile, so Margin left it as it is." }
        if error is EncryptionKeyMissing { return error.localizedDescription }
        if (error as? CocoaError)?.code == .userCancelled { return "Margin did not \(verb) \"\(name)\", since its key stayed locked." }
        if case Age.Failure.noMatch = error { return "This Mac's key does not open \"\(name)\"." }
        if error is Age.Failure { return "\"\(name)\" is not an age file Margin can read." }
        return "Margin could not \(verb) \"\(name)\". \(error.localizedDescription)"
    }

    /// Encrypt Note (D61): the open note goes into `<name>.md.age`, with what the page held saved first.
    func encryptOpenNote() async {
        guard let store, let id = openNote, !id.isEncrypted, downloading == nil, !openNoteDeleted else { return }
        if await flush()?.outcome == .failed {
            await notify("Margin could not save \"\(Self.title(of: id))\", so it left the note as it is.")
            return
        }
        do {
            try await seal(id, in: store)
        } catch {
            await notify(sealRefusal(error, id))
        }
    }

    private struct NameTaken: Error {
        let name: String
    }

    private struct OpensReadOnly: Error {}

    private struct NotAnMdNote: Error {}

    /// Only `.md` notes encrypt, since Decrypt Note gives back a `.md` file, and a base or a
    /// `.markdown` file sealed into `.md.age` would not come back as itself (M42.F3).
    static func encrypts(_ id: NoteID) -> Bool {
        !id.isEncrypted && (id.relativePath as NSString).pathExtension.lowercased() == "md"
    }

    /// "A", "A and B", "A, B and C".
    private static func listed(_ names: [String]) -> String {
        names.count < 2 ? names.joined() : names.dropLast().joined(separator: ", ") + " and " + (names.last ?? "")
    }

    private func sealRefusal(_ error: any Error, _ id: NoteID) -> String {
        let name = Self.title(of: id)
        if let taken = error as? NameTaken { return "A note named \(taken.name) is already here, so Margin left \"\(name)\" as it is." }
        if error is OpensReadOnly { return "\"\(name)\" is open read-only, so Margin left it as it is." }
        if error is NotAnMdNote { return "Margin encrypts .md notes only, so it left \"\(name)\" as it is." }
        return sealProblem(error, id, doing: "encrypt")
    }

    /// Writes a plain note's bytes into `<name>.md.age` for this Mac's key, and once that file opens
    /// to the same bytes, deletes the plain file and its snapshots for good, since the Trash would
    /// keep the words in the clear. Everything that named the note follows it to the new name.
    @discardableResult
    private func seal(_ id: NoteID, in store: NoteStore) async throws -> NoteID {
        let sealedID = NoteID(relativePath: (id.relativePath as NSString).deletingPathExtension + ".md.age")
        guard Self.encrypts(id) else { throw NotAnMdNote() }
        sealingNow.insert(id)
        defer { sealingNow.remove(id) }
        var made = false
        do {
            let note = try await store.read(id)
            guard note.readOnlyReason == nil else { throw OpensReadOnly() }
            let key = try await keyForEncrypting()
            guard let recipient = key.recipient else { throw EncryptionKeyMissing() }
            let plain = TextCodec.encode(note.text, as: note.shape)
            guard try await store.writeNewNote(sealedID, bytes: Age.encrypt(plain, to: recipient)) else {
                throw NameTaken(name: (sealedID.relativePath as NSString).lastPathComponent)
            }
            made = true
            guard try Age.decrypt(try await store.readEncrypted(sealedID).data, with: [key]) == plain else { throw CocoaError(.fileWriteUnknown) }
            unsealed[sealedID] = Unsealed(text: note.text, shape: note.shape)
            await reached(.sealed)
            try await store.erase(id, ifStill: note.diskDigest)
        } catch {
            if made { try? await store.erase(sealedID) }
            log.error("could not encrypt \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            throw error
        }
        log.notice("encrypted \(id.relativePath, privacy: .public)")
        await replaced(id, with: sealedID, in: store)
        do {
            try await store.forgetSnapshots(of: id)
        } catch {
            log.error("could not delete the snapshots of \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            await notify("Margin encrypted \"\(Self.title(of: id))\" but could not delete its earlier snapshots. \(error.localizedDescription)")
        }
        return sealedID
    }

    /// Whether the keys are unlocked, which Lock Encrypted Notes undoes.
    var encryptedNotesUnlocked: Bool { unlockedKeys != nil }

    /// Export Encryption Key… (M42.5): this Mac's keys as an age identity file only its owner can
    /// read, after Touch ID or the password, so another Mac opens the same notes.
    func exportEncryptionKey(to file: URL) async {
        let keys: [Age.Identity]
        do {
            keys = try await unlock()
        } catch is EncryptionKeyMissing {
            await notify("This Mac has no key for encrypted notes yet. Encrypt a note to make one.")
            return
        } catch {
            await notify((error as? CocoaError)?.code == .userCancelled ? "Margin did not export the key, since it stayed locked." : "Margin could not export the key. \(error.localizedDescription)")
            return
        }
        do {
            try Self.writePrivately(Data(AgeKeyFile.text(for: keys, exported: now()).utf8), to: file)
        } catch {
            log.error("could not export the key: \(String(describing: error), privacy: .public)")
            await notify("Margin could not export the key. \(error.localizedDescription)")
            return
        }
        log.notice("exported \(keys.count) keys for encrypted notes")
        await notify("Exported \(keys.count == 1 ? "the key" : "\(keys.count) keys") to \(file.lastPathComponent). Anyone with that file can read your encrypted notes.")
    }

    /// Writes `data` beside `file` as a file only its owner can read, then swaps it in, so the key
    /// never sits on disk where another user could read it.
    private static func writePrivately(_ data: Data, to file: URL) throws {
        let temporary = file.deletingLastPathComponent().appendingPathComponent(".\(file.lastPathComponent).margin-\(UUID().uuidString)")
        guard FileManager.default.createFile(atPath: temporary.path, contents: data, attributes: [.posixPermissions: 0o600]) else { throw CocoaError(.fileWriteUnknown, userInfo: [NSFilePathErrorKey: file.path]) }
        defer { try? FileManager.default.removeItem(at: temporary) }
        if FileManager.default.fileExists(atPath: file.path) {
            _ = try FileManager.default.replaceItemAt(file, withItemAt: temporary)
        } else {
            try FileManager.default.moveItem(at: temporary, to: file)
        }
    }

    /// Import Encryption Key… (M42.5): the keys an age identity file holds join this Mac's, after
    /// its own, so the notes encrypted for them open here and new notes stay encrypted for this Mac.
    func importEncryptionKey(from file: URL) async {
        guard let text = try? String(contentsOf: file, encoding: .utf8) else {
            await notify("Margin could not read \(file.lastPathComponent).")
            return
        }
        let found = AgeKeyFile.identities(in: text)
        guard !found.isEmpty else {
            await notify("That file holds no age key, such as a line that starts AGE-SECRET-KEY-1.")
            return
        }
        do {
            let here = try await encryptionKeys.identities()
            let new = found.filter { key in !here.contains { $0.encoded == key.encoded } }
            guard !new.isEmpty else {
                await notify(found.count == 1 ? "This Mac already has that key." : "This Mac already has those keys.")
                return
            }
            try await encryptionKeys.add(new)
            unlockedKeys = here + new
            log.notice("imported \(new.count) keys for encrypted notes")
            await notify(new.count == 1 ? "Imported 1 key. Notes encrypted for it open on this Mac now." : "Imported \(new.count) keys. Notes encrypted for them open on this Mac now.")
        } catch {
            await notify((error as? CocoaError)?.code == .userCancelled ? "Margin did not import the key, since this Mac's key stayed locked." : "Margin could not import the key. \(error.localizedDescription)")
        }
    }

    /// Lock Encrypted Notes (D60), and the Mac sleeping or locking its screen: the open encrypted note
    /// is saved and closed, and the keys and every plaintext Margin kept are forgotten until Touch ID or
    /// the password unlocks them again.
    func lockEncryptedNotes() async {
        if let id = openNote, id.isEncrypted {
            if await flush()?.outcome == .failed {
                // The text has nowhere else to go, so the note stays open, but the keys go, so a Mac
                // that sleeps or locks holds none (M42.F5). The next save asks for them.
                unlockedKeys = nil
                keysLoading = nil
                unsealed = unsealed.filter { $0.key == id }
                await notify("Margin could not save \"\(Self.title(of: id))\", so it kept the note open. Its key is locked, and the next save asks for it.")
                return
            }
            if let left = try? await requestClose(id) {
                _ = await save(Save(id: left.id, epoch: left.epoch, version: left.version, text: left.text, authorship: left.authorship))
            }
            openNote = nil
            movedFrom = nil
            epoch += 1
        }
        unlockedKeys = nil
        keysLoading = nil
        unsealed = [:]
        log.notice("locked encrypted notes")
    }

    /// The folder `id` sits in, as a path from the root.
    private static func folder(of id: NoteID) -> String {
        (id.relativePath as NSString).deletingLastPathComponent
    }

    /// The folder Encrypt Folder… would encrypt: the one chosen in the folder list, or else the open
    /// note's, never the notes folder itself, and nil once it keeps its notes encrypted (M42.4).
    var folderToEncrypt: String? {
        guard let store, let folder = scope ?? openNote.map(Self.folder(of:)), !folder.isEmpty, !store.isEncryptedFolder(folder) else { return nil }
        return folder
    }

    /// Encrypt Folder (M42.4): `.encrypted` goes in the folder, then each note in it and in the
    /// folders inside it is sealed as Encrypt Note seals one.
    func encryptFolder(_ folder: String) async {
        guard let store, !folder.isEmpty else { return }
        if await flush()?.outcome == .failed {
            await notify("Margin could not save the open note, so it left \(folder) as it is.")
            return
        }
        do {
            _ = try await keyForEncrypting()
            try await store.markEncrypted(folder)
        } catch {
            log.error("could not encrypt the folder \(folder, privacy: .public): \(String(describing: error), privacy: .public)")
            await notify((error as? CocoaError)?.code == .userCancelled ? "Margin did not encrypt \(folder), since its key stayed locked." : "Margin could not encrypt \(folder). \(error.localizedDescription)")
            return
        }
        let all = notes.filter { meta in
            let at = Self.folder(of: meta.id)
            return !meta.id.isEncrypted && (at == folder || at.hasPrefix(folder + "/"))
        }.map(\.id).sorted { $0.relativePath < $1.relativePath }
        let inside = all.filter(Self.encrypts)
        let others = all.filter { !Self.encrypts($0) }.map { ($0.relativePath as NSString).lastPathComponent }
        var sealed = 0
        var left: [String] = []
        // Each seal's folder event would seal the rest of the folder under this loop.
        sealingArrivals = true
        defer { sealingArrivals = false }
        for id in inside {
            do {
                try await seal(id, in: store)
                sealed += 1
            } catch {
                left.append(Self.title(of: id))
            }
        }
        var said = "Encrypted \(sealed) \(sealed == 1 ? "note" : "notes") in \(folder)."
        if !others.isEmpty { said += " Margin left \(Self.listed(others)) as \(others.count == 1 ? "it is" : "they are"), since it encrypts .md notes only." }
        if !left.isEmpty { said += " Margin could not encrypt \(Self.listed(left)) yet, and will when \(left.count == 1 ? "it opens" : "each opens")." }
        await notify(said)
    }

    /// A new note in `folder`, sealed for this Mac's key from its first byte when the folder keeps its
    /// notes encrypted (M42.4).
    private func makeNote(title: String, in folder: String, text: String, store: NoteStore) async throws -> NoteID {
        guard store.isEncryptedFolder(folder) else { return try await store.create(title: title, in: folder, text: text) }
        let key = try await keyForEncrypting()
        guard let recipient = key.recipient else { throw EncryptionKeyMissing() }
        let id = try await store.createEncrypted(title: title, in: folder, sealed: Age.encrypt(Data(text.utf8), to: recipient))
        unsealed[id] = Unsealed(text: text, shape: TextShape(encoding: .utf8, hasBOM: false, lineEnding: .lf, endsWithNewline: text.isEmpty || text.hasSuffix("\n")))
        return id
    }

    private var sealingArrivals = false

    /// How long, in seconds, a plain note's file in an encrypted folder must be still before it is
    /// sealed, so a copy still being written is not sealed half done (M42.F2).
    var arrivalSettle: TimeInterval = 2

    /// The notes being sealed or decrypted, whose saves wait for the new file.
    private var sealingNow: Set<NoteID> = []

    private var arrivalRetry: Task<Void, Never>?

    private func retryArrivals(in store: NoteStore) {
        guard arrivalRetry == nil else { return }
        let wait = arrivalSettle
        arrivalRetry = Task { [weak self] in
            try? await Task.sleep(for: .seconds(wait))
            guard let self, self.store === store else { return }
            self.arrivalRetry = nil
            await self.sealArrivals(in: store)
        }
    }

    /// A plain note in an encrypted folder, such as one Finder moved in or another Mac wrote, is
    /// sealed as soon as it is listed while the key is unlocked. With the key locked it waits for its
    /// open, which asks, so no event puts a prompt on screen (M42.4).
    private func sealArrivals(in store: NoteStore) async {
        guard unlockedKeys != nil, !sealingArrivals else { return }
        var encrypted: [String: Bool] = [:]
        let waiting = notes.filter { meta in
            guard !meta.isPlaceholder, Self.encrypts(meta.id) else { return false }
            let at = Self.folder(of: meta.id)
            if let known = encrypted[at] { return known }
            let found = store.isEncryptedFolder(at)
            encrypted[at] = found
            return found
        }.map(\.id)
        let settled = now().addingTimeInterval(-arrivalSettle)
        let still = waiting.filter { id in
            guard let url = try? store.url(for: id), let changed = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.modificationDate] as? Date else { return false }
            return changed <= settled
        }
        if still.count < waiting.count { retryArrivals(in: store) }
        guard !still.isEmpty else { return }
        sealingArrivals = true
        defer { sealingArrivals = false }
        for id in still {
            if id == openNote, await flush()?.outcome == .failed { continue }
            _ = try? await seal(id, in: store)
        }
    }

    /// Decrypt Note: the plaintext goes into `<name>.md`, and once it reads back the same, the age
    /// file is deleted.
    func decryptOpenNote() async {
        guard let store, let id = openNote, id.isEncrypted, downloading == nil, !openNoteDeleted else { return }
        let name = Self.title(of: id)
        if await flush()?.outcome == .failed {
            await notify("Margin could not save \"\(name)\", so it left the note as it is.")
            return
        }
        let plainID = NoteID(relativePath: String(id.relativePath.dropLast(".age".count)))
        sealingNow.insert(id)
        defer { sealingNow.remove(id) }
        var made = false
        do {
            let note = try await unsealedNote(id, in: store)
            let plain = TextCodec.encode(note.text, as: note.shape)
            guard try await store.writeNewNote(plainID, bytes: plain) else {
                await notify("A note named \((plainID.relativePath as NSString).lastPathComponent) is already here, so Margin left \"\(name)\" as it is.")
                return
            }
            made = true
            guard try await store.read(plainID).text.utf8.elementsEqual(note.text.utf8) else { throw CocoaError(.fileWriteUnknown) }
            await reached(.sealed)
            try await store.erase(id, ifStill: note.diskDigest)
            try? await store.forgetSnapshots(of: id)
            unsealed[id] = nil
        } catch {
            if made { try? await store.erase(plainID) }
            log.error("could not decrypt \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            await notify(sealProblem(error, id, doing: "decrypt"))
            return
        }
        log.notice("decrypted \(id.relativePath, privacy: .public)")
        await replaced(id, with: plainID, in: store)
    }

    /// The open note now lives in `new`, a file Margin wrote with the same text, and `id` is gone,
    /// so everything that named it follows as a rename does.
    private func replaced(_ id: NoteID, with new: NoteID, in store: NoteStore) async {
        if definitionsNote == id.relativePath { settings.calcDefinitions = new.relativePath }
        history.moved(id, to: new)
        await store.moveAuthorship(from: id, to: new)
        if let at = pinned.firstIndex(of: id) {
            pinned[at] = new
            savePins()
        }
        let wasOpen = openNote == id
        if wasOpen {
            openNote = new
            movedFrom = id
        }
        _ = try? await editor.send(.noteMoved(NoteMoved(from: id, to: new)))
        if wasOpen { onOpened?(new) }
        await apply(FolderEvents(paths: [id, new].map { store.root.appendingPathComponent($0.relativePath).path }, rescan: false), from: store)
        await rememberPinInodes(store)
    }

    func open(_ id: NoteID, at offset: Int? = nil) async {
        guard let store else { return }
        let previous = openNote
        if openNote != nil, await flush()?.outcome == .failed {
            log.error("kept \(self.openNote?.relativePath ?? "", privacy: .public) open, because its unsaved text could not be written")
            return
        }
        // A plain note in a folder that keeps its notes encrypted is sealed before it opens (M42.4).
        // One that cannot be sealed opens as it is and says why, rather than never opening (M42.F3).
        var staysPlain: String?
        if Self.encrypts(id), store.isEncryptedFolder(Self.folder(of: id)), !sealingArrivals {
            do {
                let sealed = try await seal(id, in: store)
                await open(sealed, at: offset)
                return
            } catch let taken as NameTaken {
                staysPlain = "\"\(Self.title(of: id))\" stays plain, since a note named \(taken.name) is already here. Rename one of them to encrypt this one."
            } catch is OpensReadOnly {
                staysPlain = "\"\(Self.title(of: id))\" stays plain, since it opens read-only."
            } catch {
                await notify(sealRefusal(error, id))
                return
            }
        }
        do {
            let note = try await editorRead(id, in: store)
            if openNote != nil, await flush()?.outcome == .failed {
                log.error("kept \(self.openNote?.relativePath ?? "", privacy: .public) open, because text typed during the read could not be written")
                return
            }
            openNote = id
            if previous != id { clearRelated() }
            if !navigating { history.opened(id, from: previous) }
            openNoteDeleted = false
            movedFrom = nil
            epoch += 1
            stopWaitingForDownload()
            let search = Query(query)
            let terms = search.terms.filter { !$0.isPattern }.map(\.text)
            let authorship = await store.authorship(of: id)
            let heading = search.headingsOnly ? Self.heading(in: note.text, holding: search) : nil
            let left = try await editor.send(.openDocument(OpenDocument(id: id, epoch: epoch, text: note.text, profile: settings.defaultProfile, selection: (offset ?? heading).map { TextSelection(anchor: $0, head: $0) }, highlightTerms: terms.isEmpty ? nil : terms, readOnly: note.readOnlyReason, authorship: authorship, holdScripts: holdsScripts(id))))
            // Text typed after the second flush was still the note before's when the page took this one (M10-P2-2).
            if let previous, previous != id, let left, !(left is NSNull), let typed = try? decodeReply(FlushResult.self, from: left), typed.id == previous {
                await writeLeft(typed, to: store)
            }
            if let previous, previous != id { await dropIfBlank(previous, in: store) }
            notesShown += 1
            if let folder { workspaces.noted(id, in: folder) }
            log.notice("opened \(id.relativePath, privacy: .public)")
            backlinksSent = nil
            await sendBacklinks()
            onOpened?(id)
            if let staysPlain { await notify(staysPlain) }
        } catch let missing as NotDownloaded {
            openNote = missing.id
            if !navigating { history.opened(missing.id, from: previous) }
            openNoteDeleted = false
            movedFrom = nil
            epoch += 1
            downloading = missing.id
            log.notice("waiting for \(missing.id.relativePath, privacy: .public) to download")
            let banner = missing.refused ? "iCloud would not download this note." : "Margin is downloading this note from iCloud."
            _ = try? await editor.send(.openDocument(OpenDocument(id: missing.id, epoch: epoch, text: "", profile: settings.defaultProfile, readOnly: banner)))
            if missing.refused { downloadWatch?.cancel() } else { watchDownload(missing.id, in: store) }
            onOpened?(missing.id)
        } catch let failure where id.isEncrypted {
            log.error("could not open \(id.relativePath, privacy: .public): \(String(describing: failure), privacy: .public)")
            await notify(sealProblem(failure, id, doing: "open"))
        } catch {
            log.error("could not open \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    private func watchDownload(_ id: NoteID, in store: NoteStore) {
        downloadWatch?.cancel()
        let check = downloadCheck
        downloadWatch = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: check)
                guard let self, !Task.isCancelled, self.store === store, self.downloading == id, self.openNote == id else { return }
                guard await store.isHere(id), self.downloading == id else { continue }
                // Cleared first, so the open cancels no task, this one among them.
                self.downloadWatch = nil
                self.downloading = nil
                await self.open(id)
                return
            }
        }
    }

    private func stopWaitingForDownload() {
        downloading = nil
        downloadWatch?.cancel()
        downloadWatch = nil
    }

    /// Writes what the page gave back of the note it let go, as a save would, though that note is no longer the open one.
    private func writeLeft(_ typed: FlushResult, to store: NoteStore) async {
        do {
            if case .written(_, let copy) = try await editorWrite(typed.id, text: typed.text, version: typed.version, in: store) {
                log.notice("saved \(typed.id.relativePath, privacy: .public) version \(typed.version), typed as another note opened")
                await refreshPinInodes(of: [typed.id], store: store)
                if let copy { await keptDiskVersion(of: typed.id, as: copy) }
            }
            await record(typed.authorship, of: typed.id, in: store)
        } catch {
            log.error("could not save \(typed.id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            await notify("Margin could not save the last changes to \"\(Self.title(of: typed.id))\". \(error.localizedDescription)")
        }
    }

    /// The notes that may link to `id` by its title: those whose text holds the title, as written or
    /// percent-encoded, those the index has not read yet, and those changed on disk since they were
    /// listed, which the index may hold an older text of (M3-P2-6).
    private func mayLink(to id: NoteID) async -> Set<NoteID> {
        let title = Self.title(of: id)
        let listed = notes.map(\.id)
        let encoded = title.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? title
        let changed = await store?.changed(since: notes) ?? []
        return Set(await index.notes(holding: [title], among: listed)).union(await index.notes(holding: [encoded], among: listed)).union(changed)
    }

    private func notify(_ text: String) async {
        _ = try? await editor.send(.notice(Notice(text: text)))
    }

    private static func title(of id: NoteID) -> String {
        let name = (id.relativePath as NSString).lastPathComponent
        return id.isEncrypted ? String(name.dropLast(".md.age".count)) : (name as NSString).deletingPathExtension
    }

    /// Where the first heading that holds every word of a # search starts, in the editor's UTF-16
    /// positions, so the note opens at it (M16.4).
    static func heading(in text: String, holding query: Query) -> Int? {
        guard !query.terms.isEmpty else { return nil }
        for line in IndexedNote.headingLines(in: text) {
            let folded = FoldedText(String(line))
            if query.allHold(in: folded) { return text.utf16.distance(from: text.startIndex, to: line.startIndex) }
        }
        return nil
    }

    enum ExportError: LocalizedError {
        case nothingOpen
        var errorDescription: String? { "Open a note to copy, share, export or print it." }
    }

    /// The diagram at the caret, drawn by the page for a file (M24.14). Nil when the page had none to
    /// give, which it has told the user about itself.
    func renderedDiagram() async throws -> RenderedDiagram? {
        guard openNote != nil else { throw ExportError.nothingOpen }
        guard let reply = try await editor.send(.renderDiagram), !(reply is NSNull) else { return nil }
        return try decodeReply(RenderedDiagram.self, from: reply)
    }

    /// The open note as one HTML document from the page, with its images read in as data URLs.
    /// With remote images off, the document refuses to load any other image, in the PDF renderer
    /// and in a browser that opens the exported file alike.
    func renderedHTML() async throws -> RenderedHTML {
        guard let store, openNote != nil else { throw ExportError.nothingOpen }
        let reply = try await editor.send(.renderHTML)
        let rendered = try decodeReply(RenderedHTML.self, from: reply ?? NSNull())
        let ready = { (page: String) in
            let inlined = HTMLDocument.inlineImages(page, root: store.root)
            return self.settings.remoteImages ? inlined : HTMLDocument.blockingRemoteImages(inlined)
        }
        return RenderedHTML(title: rendered.title, html: ready(rendered.html), text: rendered.text, print: rendered.print.map(ready), file: rendered.file.map(ready))
    }

    /// The day ${today} writes on a PDF page. Tests fix it.
    var today: () -> Date = Date.init

    /// Export… as HTML (M24.332): the open note's document with its export template.
    func noteHTML(of drawn: RenderedHTML? = nil) async throws -> String {
        guard let id = openNote else { throw ExportError.nothingOpen }
        let rendered = if let drawn { drawn } else { try await renderedHTML() }
        // M38.4: a note's HTML blocks run in the exported file, and only there.
        return HTMLDocument.templated(rendered.file ?? rendered.html, css: await pageMarks(for: id, title: rendered.title).css)
    }

    /// Export… as PDF and ⌘P (M24.33): the open note's pages, with the header and footer its
    /// properties and the settings give, in its export template (M24.332).
    func notePDF(of drawn: RenderedHTML? = nil) async throws -> Data {
        guard let id = openNote else { throw ExportError.nothingOpen }
        let rendered = if let drawn { drawn } else { try await renderedHTML() }
        let marks = await pageMarks(for: id, title: rendered.title)
        // A note whose conditional sections differ by format sends a copy of its own for paper (M24.48).
        return try await PageRenderer.pdf(HTMLDocument.templated(rendered.print ?? rendered.html, css: marks.css), marks: marks)
    }

    /// Export… as Tagged PDF (M24.595): the open note read by the page into a block list with its
    /// template's styles, drawn by native with tags, and the header, footer, cover and margin the PDF
    /// export uses. `title` is the one Export… named the file for, which `${title}` reads.
    /// Record Audio (M41.10): whether Margin may hear the microphone, what records it, where a
    /// recording waits until it stops, and who is told when one starts and stops. Tests replace each.
    var microphone: () async -> Bool = MicrophoneRecorder.allowed
    var makeRecorder: () -> any AudioRecording = { MicrophoneRecorder() }
    var recordings = FileManager.default.temporaryDirectory.appendingPathComponent("Margin Recordings")
    var onRecording: (Date?) -> Void = { _ in }
    private(set) var recordingSince: Date?
    private var activeRecorder: (any AudioRecording)?
    private var recordingFile: URL { recordings.appendingPathComponent("Recording.m4a") }

    /// Starts recording into a temp file outside the notes folder, once macOS lets Margin hear the microphone.
    func startRecording() async throws {
        guard recordingSince == nil else { throw TranscribeProblem(errorDescription: "Margin is already recording.") }
        guard openNote != nil else { throw TranscribeProblem(errorDescription: "Open a note to link the recording in.") }
        guard await microphone() else { throw TranscribeProblem(errorDescription: "Margin cannot hear the microphone. Turn Margin on in System Settings, Privacy & Security, Microphone.") }
        try FileManager.default.createDirectory(at: recordings, withIntermediateDirectories: true)
        try? FileManager.default.removeItem(at: recordingFile)
        let recorder = makeRecorder()
        try recorder.start(to: recordingFile)
        activeRecorder = recorder
        recordingSince = now()
        onRecording(recordingSince)
    }

    /// Stops recording and hands the file to Transcribe Audio…'s copy, link and transcript, then lets the temp file go.
    func stopRecording(locale: Locale) async throws {
        guard let recorder = activeRecorder else { throw TranscribeProblem(errorDescription: "Margin is not recording.") }
        activeRecorder = nil
        recordingSince = nil
        onRecording(nil)
        let file = recordingFile
        defer { try? FileManager.default.removeItem(at: file) }
        try recorder.stop()
        try await transcribeAudio(from: file, locale: locale)
    }

    /// Complete as I Type (M41.11): the rest of the sentence from the on-device model, or nothing with
    /// Claude chosen, with the switch off, or in a note kept out of AI. Nothing leaves the Mac.
    func complete(note id: NoteID, text: String, heading: String) async -> AICompletion {
        guard settings.aiChoice == .onDevice, settings.completeAsYouType, case .ready = await aiPreparation(for: id), let provider = aiProvider(), await provider.availability() == nil else { return AICompletion(text: "") }
        var reply = ""
        do {
            for try await event in provider.stream(InlineCompletion.request(text: text, heading: heading)) {
                switch event {
                case .text(let piece): reply += piece
                case .searched, .cited, .toolUse: break
                case .finished(let finish, _): if finish != .done { return AICompletion(text: "") }
                }
            }
        } catch {
            return AICompletion(text: "")
        }
        return AICompletion(text: InlineCompletion.trimmed(reply, after: text))
    }

    // MARK: Shortcuts and Spotlight (M41.13)

    /// What Spotlight is told as notes come and go. AppDelegate points it at Spotlight, and tests record it.
    var spotlight: (_ added: [NoteMeta], _ removed: [NoteID], _ replacing: Bool) async -> Void = { _, _, _ in }
    /// What Spotlight was last told, each note's title by its id, so a change sends only what moved.
    private var spotlit: [NoteID: String] = [:]
    /// Set once the first list has gone, which replaces whatever Spotlight held from before (M41.F11).
    private var spotlightSent = false

    private func updateSpotlight() async {
        let now = Dictionary(notes.map { ($0.id, $0.title) }, uniquingKeysWith: { first, _ in first })
        let added = notes.filter { spotlit[$0.id] != $0.title }
        let removed = spotlit.keys.filter { now[$0] == nil }
        spotlit = now
        // Notes deleted while Margin was closed are in no list here, so the first list replaces Spotlight's.
        let replacing = !spotlightSent
        guard replacing || !added.isEmpty || !removed.isEmpty else { return }
        spotlightSent = true
        await spotlight(added, removed, replacing)
    }

    private static let noFolder = "Margin has no notes folder yet. Open Margin and choose one."

    /// New Note: a note at the top of the notes folder, named from `title` and holding `text`. It does not open.
    func newNote(title: String, text: String) async throws -> NoteMeta {
        guard let store else { throw IntentProblem(Self.noFolder) }
        let id: NoteID
        do {
            id = try await makeNote(title: title, in: "", text: text, store: store)
        } catch {
            throw IntentProblem("Margin could not create \"\(title)\". \(error.localizedDescription)")
        }
        await apply(FolderEvents(paths: [store.root.appendingPathComponent(id.relativePath).path], rescan: false), from: store)
        guard let meta = notes.first(where: { $0.id == id }) else { throw IntentProblem("Margin wrote \(id.relativePath) and could not list it.") }
        return meta
    }

    /// Append to Note, through the store as typing writes. The open note's unsaved text is saved
    /// first, and the page then gets the note with the text at its end.
    func append(_ text: String, to id: NoteID) async throws {
        guard let store else { throw IntentProblem(Self.noFolder) }
        await flush()
        guard let note = try? await store.peek(id) else { throw IntentProblem("Margin could not read \(id.relativePath).") }
        if let reason = note.readOnlyReason { throw IntentProblem(reason) }
        let written: AcrossUndo?
        do {
            written = try await store.change(id, to: Self.appended(text, to: note.text), ifStill: note.diskDigest)
        } catch {
            throw IntentProblem("Margin could not write \(id.relativePath).")
        }
        guard written != nil else { throw IntentProblem("\(id.relativePath) changed on disk just then, so Margin left it alone.") }
        await apply(FolderEvents(paths: [store.root.appendingPathComponent(id.relativePath).path], rescan: false), from: store)
    }

    /// The text on a line of its own after the note's last line, ending as the note's lines end.
    static func appended(_ text: String, to note: String) -> String {
        let newline = note.contains("\r\n") ? "\r\n" : "\n"
        let line = text.hasSuffix("\n") ? text : text + newline
        return note.isEmpty || note.hasSuffix("\n") ? note + line : note + newline + line
    }

    /// Find Notes: the notes that hold the words, as the search field finds them.
    func findNotes(_ words: String) async -> [NoteMeta] {
        let trimmed = words.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }
        return await index.searchReporting(trimmed).notes
    }

    func notes(with ids: [NoteID]) -> [NoteMeta] {
        let byID = Dictionary(notes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return ids.compactMap { byID[$0] }
    }

    /// The notes a Shortcuts picker offers first.
    func recentNotes() -> [NoteMeta] {
        Array(Self.newestFirst(notes).prefix(20))
    }

    func openFromShortcut(_ id: NoteID) async throws {
        guard notes.contains(where: { $0.id == id }) else { throw IntentProblem("Margin could not find \(id.relativePath).") }
        await open(id)
    }

    /// Ask About Notes: the passages Ask About Notes finds, under the folder's rules, answered by the
    /// provider Settings chooses, with each claim citing its note. Nothing goes with AI off.
    func askAboutNotes(_ question: String) async throws -> String {
        guard settings.aiChoice != .off, let provider = aiProvider() else { throw IntentProblem("AI is off in Settings.") }
        if let reason = await provider.availability() { throw IntentProblem(reason.sentence) }
        let found = await askNotes(question)
        guard let first = found.passages.first else { return "No note AI may read holds the words of that question." }
        let text = found.passages.map { "Note: \($0.id.relativePath)\n" + ($0.heading.map { "Heading: \($0)\n" } ?? "") + $0.text }.joined(separator: "\n\n")
        guard var request = AICommand.request(for: AIRun(run: 0, command: "ai.ask", scope: .note, text: text, detail: question, note: first.id)) else {
            throw IntentProblem("Ask About Notes needs a question.")
        }
        switch await aiPreparation(for: first.id) {
        case .refused(let reason): throw IntentProblem(reason)
        case .ready(let context): request.context = context
        }
        // M41.19: Ask About Notes' own model, when `.margin/ai.json` names one the provider offers.
        let named = await namedModel(for: AIRun(run: 0, command: "ai.ask", scope: .note, text: "", detail: question, note: first.id))
        request.model = named
        var reply = ""
        var finish = AIFinish.failed("The reply stopped partway.")
        var usage: AIUsage?
        do {
            for try await event in provider.stream(request) {
                switch event {
                case .text(let piece): reply += piece
                case .searched, .cited, .toolUse: break
                case .finished(let ended, let counted):
                    finish = ended
                    usage = counted
                }
            }
        } catch {
            finish = .failed(error.localizedDescription)
        }
        let chosen = named.flatMap { name in CommandModels.rates(for: name, choice: settings.aiChoice).map { (model: name, rates: $0) } }
        let model = chosen == nil && settings.aiChoice == .claude ? settings.claudeModel : nil
        let hosted = chosen ?? settings.runModel
        let kind: AIFinishKind = switch finish {
        case .done: .done
        case .cancelled: .cancelled
        case .length: .length
        case .refused: .refused
        case .failed: .failed
        }
        aiLog.append(AILogEntry(
            time: aiNow().formatted(.iso8601), provider: settings.aiChoice.rawValue, model: model?.rawValue ?? hosted?.model, scope: .note,
            input: usage?.input ?? 0, output: usage?.output ?? 0, cacheRead: usage?.cacheRead ?? 0, cacheWrite: usage?.cacheWrite ?? 0,
            cost: (model.flatMap { model in usage.map { AIPrices.cost($0, model: model) } } ?? hosted.flatMap { chosen in usage.map { AIPrices.cost($0, rates: chosen.rates) } }).map { ($0 * 100_000).rounded() / 100_000 }, finish: kind
        ))
        switch finish {
        case .done: return reply.trimmingCharacters(in: .whitespacesAndNewlines)
        case .cancelled: throw IntentProblem("Ask About Notes stopped.")
        case .length: throw IntentProblem("The answer was cut off.")
        case .refused(let reason), .failed(let reason): throw IntentProblem(reason)
        }
    }

    /// The speech models Transcribe Audio… needs, which tests replace (M41.8).
    var speechModels = SpeechModels.system

    struct TranscribeProblem: LocalizedError {
        var errorDescription: String?
    }

    /// Transcribe Audio… (M41.8): the recording is copied into the attachments folder, named as a
    /// pasted image is, and the page links it at the caret. The language's model is downloaded
    /// first when it is not here, with its progress shown, and the transcript then lands below the
    /// link as a proposal. A file that is not audio, or a language this Mac cannot transcribe, stops
    /// it before anything is copied.
    func transcribeAudio(from source: URL, locale: Locale) async throws {
        guard let store else { throw PasteError.noFolder }
        guard let id = openNote else { throw TranscribeProblem(errorDescription: "Open a note to link the recording in.") }
        guard AudioTranscript.isAudio(source) else { throw TranscribeProblem(errorDescription: "Margin transcribes M4A, MP3, WAV, AIFF and CAF files.") }
        let language = Locale.current.localizedString(forIdentifier: locale.identifier) ?? locale.identifier
        guard await speechModels.supported(locale) else { throw TranscribeProblem(errorDescription: "Margin cannot transcribe \(language) on this Mac.") }
        guard let data = try? Data(contentsOf: source), !data.isEmpty else { throw TranscribeProblem(errorDescription: "Margin could not read \(source.lastPathComponent).") }
        let path = try await store.writeAttachment(data, extension: source.pathExtension.lowercased(), at: now())
        _ = try await editor.send(.runCommand(RunCommand(name: "insertAudio", text: path)))
        if await !speechModels.installed(locale) {
            // Progress comes from AssetInventory's own task, so it streams to one task here that shows each new whole percent in order.
            let (percents, sink) = AsyncStream<Int>.makeStream()
            let shown = Task { [editor] in
                var last: Int?
                for await percent in percents where percent != last {
                    last = percent
                    _ = try? await editor.send(.notice(Notice(text: "Downloading the speech model for \(language), \(percent)%.")))
                }
            }
            defer { sink.finish() }
            try await speechModels.install(locale) { fraction in sink.yield(Int((fraction * 100).rounded(.down))) }
            sink.finish()
            await shown.value
        }
        let file = store.root.appendingPathComponent(path)
        let markdown = AudioTranscript.markdown(try await Task.detached(priority: .userInitiated) { try await AudioTranscript.segments(file, locale: locale) }.value)
        guard !markdown.isEmpty else { throw TranscribeProblem(errorDescription: "Margin heard no words in \(file.lastPathComponent).") }
        _ = try await editor.send(.transcript(Transcript(id: id, path: path, markdown: markdown)))
    }

    /// Describe Image's provider, log and clock, which AppDelegate sets and tests replace (M41.7).
    var aiProvider: () -> (any AIProvider)? = { nil }
    var aiLog = AILog(file: nil)
    var aiNow: () -> Date = Date.init

    /// What Describe Image's Send bar names: the image's file, its bytes and the visual tokens
    /// Claude reads it as, or why it cannot go (M41.7).
    func imageToDescribe(note id: NoteID, path: String) async -> ImageToDescribe {
        switch await imageForClaude(note: id, path: path) {
        case .failure(let refusal): ImageToDescribe(problem: refusal.reason)
        case .success(let found): ImageToDescribe(name: found.name, bytes: found.image.data.count, tokens: ImageDescription.tokens(width: found.width, height: found.height))
        }
    }

    /// Describe Image: the image goes to Claude with the alt text and caption's format, checked again
    /// as the Send bar's was, and the run goes in the AI log with its counts and no words.
    func describeImage(note id: NoteID, path: String) async -> ImageDescribed {
        let found: FoundImage
        switch await imageForClaude(note: id, path: path) {
        case .failure(let refusal): return ImageDescribed(problem: refusal.reason)
        case .success(let image): found = image
        }
        guard let provider = aiProvider() else { return ImageDescribed(problem: Self.needsClaude) }
        if let reason = await provider.availability() { return ImageDescribed(problem: reason.sentence) }
        var reply = ""
        var finish = AIFinish.failed("The reply stopped partway.")
        var usage: AIUsage?
        do {
            for try await event in provider.stream(ImageDescription.request(for: found.image)) {
                switch event {
                case .text(let text): reply += text
                case .searched, .cited, .toolUse: break
                case .finished(let ended, let counted):
                    finish = ended
                    usage = counted
                }
            }
        } catch {
            finish = .failed(error.localizedDescription)
        }
        let model = settings.claudeModel
        let kind: AIFinishKind = switch finish {
        case .done: .done
        case .cancelled: .cancelled
        case .length: .length
        case .refused: .refused
        case .failed: .failed
        }
        aiLog.append(AILogEntry(
            time: aiNow().formatted(.iso8601), provider: AIChoice.claude.rawValue, model: model.rawValue, scope: .image,
            input: usage?.input ?? 0, output: usage?.output ?? 0, cacheRead: usage?.cacheRead ?? 0, cacheWrite: usage?.cacheWrite ?? 0,
            cost: usage.map { (AIPrices.cost($0, model: model) * 100_000).rounded() / 100_000 }, finish: kind
        ))
        switch finish {
        case .done:
            guard let text = ImageDescription.read(reply) else { return ImageDescribed(problem: "Claude's reply was not an alt text and a caption.") }
            return ImageDescribed(alt: text.alt, caption: text.caption)
        case .cancelled: return ImageDescribed(problem: "Describe Image stopped.")
        case .length: return ImageDescribed(problem: "Claude's reply was cut off.")
        case .refused(let reason), .failed(let reason): return ImageDescribed(problem: reason)
        }
    }

    static let needsClaude = "Describe Image needs Claude. Choose Claude in Settings, AI."

    struct FoundImage {
        var name: String
        var image: AIImage
        var width: Int
        var height: Int
    }

    struct ImageRefusal: Error {
        var reason: String
    }

    /// The image a note links, by the path the link names, when it may go to Claude: Claude is
    /// chosen, the note's AI rules allow it, and the file is in the notes folder, here from iCloud,
    /// of a kind Claude reads, and within its bytes and sides.
    private func imageForClaude(note id: NoteID, path: String) async -> Result<FoundImage, ImageRefusal> {
        let refuse = { (reason: String) in Result<FoundImage, ImageRefusal>.failure(ImageRefusal(reason: reason)) }
        guard settings.aiChoice == .claude else { return refuse(Self.needsClaude) }
        guard let store, notes.contains(where: { $0.id == id }) else { return refuse("Margin could not find that note.") }
        if case .refused(let reason) = await aiPreparation(for: id) { return refuse(reason) }
        let named = path.removingPercentEncoding ?? path
        let file = store.root.appendingPathComponent(id.relativePath).deletingLastPathComponent().appendingPathComponent(named).standardizedFileURL
        let root = store.root.standardizedFileURL.resolvingSymlinksInPath().path
        guard file.resolvingSymlinksInPath().path.hasPrefix(root + "/") else { return refuse("Describe Image sends only images in the notes folder.") }
        guard FileManager.default.fileExists(atPath: file.path) else { return refuse("Margin has no file at \(named).") }
        let name = file.lastPathComponent
        guard ICloudFile(isDataless: isDataless, startDownload: startDownload).isHere(file) else { return refuse("\(name) is still downloading from iCloud.") }
        let size = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? Int ?? 0
        guard size <= ImageDescription.largest else { return refuse("\(name) is larger than 7.5 MB, the most Margin can send to Claude.") }
        guard let data = try? Data(contentsOf: file) else { return refuse("Margin could not read \(name).") }
        guard let kind = ImageDescription.mediaType(data) else { return refuse("Describe Image sends PNG, JPEG, GIF and WebP images.") }
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int, let height = properties[kCGImagePropertyPixelHeight] as? Int else {
            return refuse("Margin could not read \(name) as an image.")
        }
        guard width <= ImageDescription.side, height <= ImageDescription.side else { return refuse("\(name) is larger than the 8000 by 8000 pixels Claude takes.") }
        return .success(FoundImage(name: name, image: AIImage(mediaType: kind, data: data), width: width, height: height))
    }

    func noteTaggedPDF(title: String) async throws -> Data {
        guard let id = openNote else { throw ExportError.nothingOpen }
        let marks = await pageMarks(for: id, title: title)
        return try await taggedPDF(id: id, text: try await exportText(of: id), title: nil, marks: marks)
    }

    /// A note's text for an export, which writes an encrypted note's words, since the user asked for
    /// them, read through the key (D61, M42.F4). Any other note is read as a search reads it.
    private func exportText(of id: NoteID) async throws -> String {
        guard let store else { throw ExportError.nothingOpen }
        guard id.isEncrypted else { return try await store.peek(id).text }
        if let kept = unsealed[id] { return kept.text }
        return try await editorRead(id, in: store).text
    }

    /// The page's block list for `text`, with `title` in place of the page's when given, drawn with tags.
    private func taggedPDF(id: NoteID, text: String, title: String?, marks: PageMarks) async throws -> Data {
        guard let store else { throw ExportError.nothingOpen }
        let reply = try await editor.send(.taggedDocument(TaggedDocumentRequest(id: id, text: text, css: marks.css)))
        var document = try decodeReply(TaggedDocument.self, from: reply ?? NSNull())
        if let title { document.title = title }
        let root = store.root, icloud = ICloudFile(isDataless: isDataless, startDownload: startDownload)
        guard let data = TaggedPDF.export(document, marks: marks, image: { Self.taggedImage($0, root: root, icloud: icloud) }) else { throw CocoaError(.fileWriteUnknown) }
        return data
    }

    /// An image a Tagged PDF shows: a file in the notes folder that is here from iCloud and no larger
    /// than an HTML export inlines. A web address is never fetched, so its Figure keeps only its Alt.
    nonisolated static func taggedImage(_ src: String, root: URL, icloud: ICloudFile) -> CGImage? {
        guard let url = URL(string: src), let file = NoteFileResource.resolve(url, in: root), icloud.isHere(file),
              let size = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? Int, size <= HTMLDocument.largestInlinedImage,
              let source = CGImageSourceCreateWithURL(file as CFURL, nil) else { return nil }
        return CGImageSourceCreateImageAtIndex(source, 0, nil)
    }

    /// The header, footer, cover and template for an export of the note `id`, read after the open
    /// note is saved so its front matter holds the last keystrokes. A section is titled by its heading.
    func pageMarks(for id: NoteID, title: String, section: Bool = false) async -> PageMarks {
        if id == openNote { _ = await flush() }
        let text = (try? await exportText(of: id)) ?? ""
        let day = Date.ISO8601FormatStyle(timeZone: .current).year().month().day().dateSeparator(.dash)
        var marks = PageMarks.of(note: text, title: title, header: settings.pdfHeader, footer: settings.pdfFooter, today: today().formatted(day), cover: settings.pdfCover, section: section)
        // A template still in iCloud waits on its download, so the read runs off the main actor.
        let read = readExportTemplate, name = marks.template ?? settings.pdfTemplate, folder = folder
        marks.css = await Task.detached { read(name, folder) }.value
        marks.margin = ExportTemplates.margin(of: marks.css)
        return marks
    }

    /// Copy as Markdown (M15.4): the open note's source, saved first so it holds the last keystrokes.
    func markdownSource() async throws -> String {
        guard let store, let id = openNote else { throw ExportError.nothingOpen }
        _ = await flush()
        return id.isEncrypted ? try await exportText(of: id) : try await store.read(id).text
    }

    /// Export as Markdown (M15.3): the open note's text with its images pointed at `attachments/`.
    func markdownBundle() async throws -> MarkdownBundle {
        guard openNote != nil else { throw ExportError.nothingOpen }
        let reply = try await editor.send(.markdownBundle)
        return try decodeReply(MarkdownBundle.self, from: reply ?? NSNull())
    }

    /// Share… (D16): the open note as rich text and its Markdown file, saved first so the file
    /// holds what the editor shows.
    func shareItems() async throws -> [ShareItem] {
        guard let store, let id = openNote else { throw ExportError.nothingOpen }
        _ = await flush()
        let rendered = try await renderedHTML()
        return Sharing.items(html: rendered.html, file: store.root.appendingPathComponent(id.relativePath))
    }

    enum FontSizeChange: Sendable { case bigger, smaller, reset }

    static let defaultFontSize = AppSettings.defaultFontSize
    static let fontSizes = 10.0...32.0

    /// What the page shows: the kept settings, with no line width while the panel fills the screen.
    var editorSettings: EditorSettings {
        var editor = settings.editor
        if panelExpanded { editor.maxLineWidth = nil }
        editor.region = .current
        return editor
    }

    /// ⌘+, ⌘- and ⌘0: one point bigger or smaller, within 10 to 32, or back to the default. The size is kept.
    func changeFontSize(_ change: FontSizeChange) async {
        let size = switch change {
        case .bigger: settings.fontSize + 1
        case .smaller: settings.fontSize - 1
        case .reset: Self.defaultFontSize
        }
        settings.fontSize = min(max(size, Self.fontSizes.lowerBound), Self.fontSizes.upperBound)
        await sendSettings()
    }

    /// While the panel fills the screen its text fills the width, and the kept line width waits.
    func setPanelExpanded(_ expanded: Bool) async {
        panelExpanded = expanded
        await sendSettings()
    }

    /// ⌘⇧M: hidden syntax on or off, and the choice is kept.
    func toggleHideSyntax() async {
        await change(.hideSyntax(!settings.hideSyntax))
    }

    /// View, Edit Without Marks: the caret's line hides its marks too, and the choice is kept (M33.1).
    func toggleEditWithoutMarks() async {
        await change(.editWithoutMarks(!settings.editWithoutMarks))
    }

    /// ⌥⌘T: typewriter scrolling on or off, and the choice is kept (M17.2).
    func toggleTypewriter() async {
        await change(.typewriter(!settings.typewriter))
    }

    /// ⌘D: Focus Mode on or off, and the choice is kept (M17.1).
    func toggleFocusMode() async {
        await change(.focusMode(!settings.focusMode))
    }

    /// Applies one editor setting from Settings and shows it in the open note. Remote images
    /// change the page's security policy, so the open note is saved and the page loads again.
    func change(_ setting: AppSettings.EditorSetting) async {
        if case .remoteImages(let on) = setting {
            guard on != settings.remoteImages else { return }
            if openNote != nil, await flush()?.outcome == .failed {
                log.error("kept remote images \(on ? "off" : "on", privacy: .public), because the open note's text could not be saved before the page reloads")
                return
            }
            settings.apply(setting)
            editor.reload(remoteImages: on)
            return
        }
        settings.apply(setting)
        await sendSettings()
    }

    /// Applies one file setting from Settings and rescans the notes folder, keeping the open note open.
    /// The open note stays open in the page, so text typed during the scan still saves. A later
    /// change that starts meanwhile wins over this one's older scan.
    func change(_ setting: AppSettings.FileSetting) async {
        if openNote != nil, await flush()?.outcome == .failed {
            log.error("kept the file settings, because the open note's text could not be saved before the rescan")
            return
        }
        settings.apply(setting)
        guard let store, let folder else { return }
        rescans += 1
        let mine = rescans
        await store.reconfigure(extensions: settings.extensions, attachmentsFolder: settings.attachmentsFolder)
        do {
            let scanned = try await store.scan()
            await reached(.rescanned)
            guard mine == rescans, self.store === store else { return }
            notes = scanned
            await search(query)
            await index.build(root: folder, notes: scanned)
            await notesChanged()
        } catch {
            log.error("could not rescan \(folder.path, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    private var rescans = 0
    private var panelExpanded = false

    /// Reads keybindings.json and tells the page, whose answer is what every command really has.
    /// A broken file sends no bindings, so keys that were working go back to their defaults.
    func loadBindings() async {
        var bindings: [String: [KeyChord]?] = [:]
        var problem: String?
        if let bindingsFile {
            switch KeyBindingsFile.read(bindingsFile) {
            case .missing: break
            case .bindings(let read): bindings = read
            case .broken(let reason): problem = reason
            }
        }
        guard let reply = try? await editor.send(.bindings(Bindings(bindings: bindings))), let resolved = try? decodeReply(ResolvedKeys.self, from: reply) else { return }
        onKeysResolved?(resolved, problem)
    }

    /// One edit from the Shortcuts pane, which shows the result once the page has resolved it.
    func changeShortcut(_ id: String, _ change: KeyBindingsFile.Change) async {
        guard let bindingsFile else { return }
        do {
            try KeyBindingsFile.apply(change, to: id, in: bindingsFile)
        } catch {
            log.error("could not write keybindings.json: \(String(describing: error), privacy: .public)")
        }
        await loadBindings()
    }

    func resetShortcuts() async {
        guard let bindingsFile else { return }
        do {
            try KeyBindingsFile.removeAll(in: bindingsFile)
        } catch {
            log.error("could not reset keybindings.json: \(String(describing: error), privacy: .public)")
        }
        await loadBindings()
    }

    /// Reads the file again each time something changes it.
    func watchBindings() {
        guard let bindingsFile, let watcher = FolderWatcher(root: bindingsFile.deletingLastPathComponent()) else { return }
        bindingsWatcher = watcher
        let name = bindingsFile.lastPathComponent
        watchingBindings = Task { [weak self] in
            for await events in watcher.events where events.rescan || events.paths.contains(where: { ($0 as NSString).lastPathComponent == name }) {
                await self?.loadBindings()
            }
        }
    }

    func stopWatchingBindings() async {
        bindingsWatcher?.stop()
        watchingBindings?.cancel()
        await watchingBindings?.value
        bindingsWatcher = nil
    }

    /// Whether the open note may go to AI. Each run reads the rules fresh, and typing `ai: false`
    /// counts at once, so the flush comes first.
    func aiPreparation(for chosen: NoteID? = nil) async -> AIPreparation {
        guard let folder, let store, let id = chosen ?? openNote else { return .refused("Open a note first.") }
        guard !id.isEncrypted else { return .refused(Self.encryptedRefusal) }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        guard let note = try? await store.peek(id) else { return .refused("Margin could not read this note.") }
        if let reason = workspace.refusal(note: id, text: note.text) { return .refused(reason) }
        return .ready(workspace.instructions.map { [AIContextNote(title: "Project instructions", text: $0)] } ?? [])
    }

    /// Notes whose `depends:` names a note written after them, or a note that is gone. The dates on
    /// disk say which came later, so accepting an update clears a row with no record to keep.
    func needsReview() async -> [DependsRow] {
        guard let folder, let store else { return [] }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        var rows: [DependsRow] = []
        for meta in await index.search("depends").sorted(by: { $0.id.relativePath < $1.id.relativePath }) {
            guard let note = try? await store.peek(meta.id), workspace.refusal(note: meta.id, text: note.text) == nil else { continue }
            for target in AIDepends.targets(in: note.text) {
                // A note kept out of AI reads as missing, since its text would go with the update.
                guard let id = LinkRoute.wikilink(target, among: notes), let found = notes.first(where: { $0.id == id }),
                      let text = try? await store.peek(id).text, workspace.refusal(note: id, text: text) == nil else {
                    rows.append(DependsRow(id: meta.id, target: target, state: .missing))
                    continue
                }
                if found.modified > meta.modified { rows.append(DependsRow(id: meta.id, target: target, dependency: id, state: .changed)) }
            }
        }
        return rows
    }

    /// The passages a question points at, best first, from notes the folder's rules let through.
    /// On this Mac they stay inside one window, since a split would answer each half alone.
    func askNotes(_ question: String) async -> AskNotes {
        guard let folder, let store else { return AskNotes(passages: [], context: []) }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        // A hosted model reads as much as Claude. The on-device model needs one small window.
        let words = settings.aiChoice == .claude || settings.aiChoice.hosted != nil ? 6000 : 1100
        let context = workspace.instructions.map { [AIContextNote(title: "Project instructions", text: $0)] } ?? []
        if let sectionStore {
            let found = await retrieved(question, in: sectionStore, workspace: workspace, room: words, store: store)
            return AskNotes(passages: found.map(\.passage), context: AIPreparation.ready(context).reply.context)
        }
        let terms = AskPassages.terms(of: question)
        var hits: [NoteID: Int] = [:]
        var order: [NoteID] = []
        for term in terms {
            for meta in await index.search(term) {
                if hits[meta.id] == nil { order.append(meta.id) }
                hits[meta.id, default: 0] += 1
            }
        }
        let ranked = order.enumerated().sorted { (hits[$0.element] ?? 0, $1.offset) > (hits[$1.element] ?? 0, $0.offset) }.map(\.element)
        var room = words
        var passages: [AskPassage] = []
        for id in ranked where room > 0 && passages.count < 8 {
            guard let note = try? await store.peek(id), workspace.refusal(note: id, text: note.text) == nil,
                  let found = AskPassages.best(in: AskPassages.withoutProtected(note.text), terms: terms, maxWords: min(600, room)) else { continue }
            room -= found.text.split(whereSeparator: \.isWhitespace).count
            passages.append(AskPassage(id: id, heading: found.heading, text: found.text))
        }
        return AskNotes(passages: passages, context: AIPreparation.ready(context).reply.context)
    }

    /// M50.4 to M50.6: the fused search over the section store, Find by meaning when it is on, and
    /// the notes' titles. The open note goes in as it is now, since a question can follow typing
    /// before any file event does.
    private func retrieved(_ question: String, in sections: SectionStore, workspace: AIWorkspace, room: Int, store: NoteStore, inside: (@Sendable (NoteID) -> Bool)? = nil, excluding: Set<NoteID> = []) async -> [NotesRetrieval.Found] {
        await sectionBuild?.value
        if let open = openNote, let note = try? await store.peek(open) { await sections.update(open, text: note.text, rules: workspace) }
        let sources = retrievalSources(sections)
        return await NotesRetrieval.passages(for: question, from: sources, rules: workspace, room: room, inside: inside, excluding: excluding) { id in (try? await store.peek(id))?.text }
    }

    /// The chosen notes as they stand, for a change across notes. Each is checked against the
    /// folder's rules here, so a note kept out of AI never reaches the page for sending.
    func readAcross(_ ids: [NoteID]) async -> AcrossNotes {
        guard let folder, let store else { return AcrossNotes(notes: [], context: []) }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        var notes: [AcrossNote] = []
        for id in ids {
            guard let note = try? await store.peek(id) else {
                notes.append(AcrossNote(id: id, problem: "Margin could not read this note."))
                continue
            }
            if let reason = workspace.refusal(note: id, text: note.text) ?? note.readOnlyReason {
                notes.append(AcrossNote(id: id, problem: reason))
            } else {
                notes.append(AcrossNote(id: id, text: note.text, digest: note.diskDigest.hex))
            }
        }
        let context = workspace.instructions.map { [AIContextNote(title: "Project instructions", text: $0)] } ?? []
        return AcrossNotes(notes: notes, context: AIPreparation.ready(context).reply.context)
    }

    /// A chat turn's rules (M41.4): the open note's, as every run reads them, unless the list left
    /// it out, then the notes and folders the list adds.
    func chatPreparation(note: NoteID?, adds: [String]) async -> AIPreparation {
        var context: [AIContextNote]
        if let note {
            switch await aiPreparation(for: note) {
            case .refused(let reason): return .refused(reason)
            case .ready(let notes): context = notes
            }
        } else {
            guard let folder else { return .refused("Open a notes folder first.") }
            let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
            if let paused = workspace.paused { return .refused(paused) }
            context = workspace.instructions.map { [AIContextNote(title: "Project instructions", text: $0)] } ?? []
        }
        return .ready(context + (await chatAdditions(adds).notes))
    }

    /// The words a turn may send: a hosted model reads as much as Claude, and the on-device model one small window.
    private var askRoom: Int {
        settings.aiChoice == .claude || settings.aiChoice.hosted != nil ? 6000 : 1100
    }

    /// Chat's All notes row (M50.7): the passages this question would send, searched with the last
    /// two questions before it, packed to the provider's room.
    /// What a turn sends besides its list's notes: the passages it names, the count it keeps, and a
    /// search of each `@` folder too big for the room, inside that folder (M50.10).
    func chatPassages(for turn: ChatSend) async -> [AIContextNote] {
        var going = turn.count == true ? await chatPassages(turn.passages ?? [], question: turn.question) : await chatPassages(turn.passages ?? [])
        let searched = (await chatAdditions(turn.adds ?? []).rows).filter { $0.searched == true }.map(\.path)
        guard !searched.isEmpty, let folder, let store, let sectionStore else { return going }
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        let room = askRoom / searched.count
        for path in searched {
            let found = await retrieved(turn.question, in: sectionStore, workspace: workspace, room: room, store: store, inside: { $0.relativePath.hasPrefix(path) })
            going += found.map { passage in AIContextNote(title: passage.heading.map { "\(passage.id.relativePath) › \($0)" } ?? passage.id.relativePath, text: passage.text, note: passage.id) }
        }
        return going
    }

    func chatFind(_ question: String, earlier: [String]) async -> [ChatPassage] {
        await chatFind(question, earlier: earlier, excluding: [])
    }

    /// `excluding` leaves out notes the answer that missed already had, for Search Harder (M50.10).
    func chatFind(_ question: String, earlier: [String], excluding: [String]) async -> [ChatPassage] {
        guard let folder, let store, let sectionStore else { return [] }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        let found = await retrieved(NotesRetrieval.query(question, earlier: earlier), in: sectionStore, workspace: workspace, room: askRoom, store: store, excluding: Set(excluding.map(NoteID.init(relativePath:))))
        return found.map { ChatPassage(note: $0.id.relativePath, heading: $0.heading, hash: $0.hash, words: $0.text.split(whereSeparator: \.isWhitespace).count) }
    }

    /// What the fused search reads: the section store, Find by meaning when it is on, the notes'
    /// titles, and the note index's links and properties.
    private func retrievalSources(_ sections: SectionStore) -> NotesRetrieval.Sources {
        let index = index
        return NotesRetrieval.Sources(
            sections: sections, semantic: settings.semanticSearch ? semantic : nil, notes: notes.filter { !$0.isPlaceholder }.map(\.id),
            neighbourhood: { await index.neighbourhood(of: $0) }, properties: { await index.allProperties },
            text: { [store] id in
                guard let store else { return nil }
                return (try? await store.peek(id))?.text
            }
        )
    }

    /// Margin's note tools for one chat turn (M50.9), for a provider that takes tools, with the
    /// rounds and words the folder's `.margin/ai.json` allows. Each read checks the folder's rules
    /// against the note's text as it is now.
    func notesToolbox() async -> (box: NotesToolbox, rounds: Int)? {
        guard settings.aiChoice == .claude || settings.aiChoice.hosted != nil || settings.aiChoice == .local, let folder, let sectionStore else { return nil }
        await sectionBuild?.value
        let reads = await Task.detached { AIWorkspace.read(root: folder) }.value.reads
        // The toolbox lives for one turn, so holding the model costs nothing.
        let notes = NotesToolbox.Notes(
            search: { [self] query in await toolSearch(query) },
            section: { [self] note, heading in await toolSection(note, heading: heading) },
            links: { [self] note in await toolLinks(note) },
            property: { [self] key, value in await toolProperty(key, value) }
        )
        _ = sectionStore
        return (NotesToolbox(notes: notes, words: reads.words), reads.rounds)
    }

    /// What All notes' turn may read with the note tools, or nothing when the provider takes no tools.
    func chatReads() async -> ChatReads? {
        guard let reads = await notesToolbox() else { return nil }
        let words = await Task.detached { [folder] in folder.map { AIWorkspace.read(root: $0).reads.words } ?? 0 }.value
        return ChatReads(rounds: reads.rounds, words: words)
    }

    /// The rules as they are now, and whether they let `note` into AI as its text is now.
    private func readable(_ note: NoteID) async -> (workspace: AIWorkspace, text: String)? {
        guard let folder, let store, notes.contains(where: { $0.id == note && !$0.isPlaceholder }) else { return nil }
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        guard let text = (try? await store.peek(note))?.text, workspace.refusal(note: note, text: text) == nil else { return nil }
        return (workspace, text)
    }

    private func toolSearch(_ query: String) async -> [NotesRetrieval.Found] {
        guard let folder, let store, let sectionStore else { return [] }
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        return await retrieved(query, in: sectionStore, workspace: workspace, room: 1500, store: store)
    }

    /// One section, cut from the note as it is now, or a linked PDF's page from the store (M50.F3).
    private func toolSection(_ note: NoteID, heading: String?) async -> NotesToolbox.Read {
        guard let sectionStore, let readable = await readable(note) else { return .noNote }
        let open = AskPassages.sections(of: AskPassages.withoutProtected(readable.text)).filter { !$0.text.isEmpty }.map { (heading: $0.heading, text: $0.text) }
        let pages = await sectionStore.sections(of: note).filter { $0.heading?.range(of: #", page \d+$"#, options: .regularExpression) != nil }.map { (heading: $0.heading, text: $0.text) }
        let all = open + pages
        guard let heading else {
            guard let first = all.first(where: { !$0.text.hasPrefix("---") && !$0.text.hasPrefix("+++") }) ?? all.first else { return .noHeading("") }
            return .section(heading: first.heading, text: first.text)
        }
        guard let match = all.first(where: { $0.heading?.caseInsensitiveCompare(heading) == .orderedSame }) else { return .noHeading(heading) }
        return .section(heading: match.heading, text: match.text)
    }

    private func toolLinks(_ note: NoteID) async -> [NoteID]? {
        guard let sectionStore, await readable(note) != nil else { return nil }
        let linked = await index.neighbourhood(of: [note])[note] ?? []
        let held = await sectionStore.holds(Array(linked))
        return held.sorted { $0.relativePath < $1.relativePath }
    }

    private func toolProperty(_ key: String, _ value: String) async -> [NoteID] {
        guard let sectionStore else { return [] }
        let wanted = value.lowercased()
        let holds: (NoteProperties) -> Bool = { properties in
            if key.lowercased() == "tags" { return properties.tags.contains { $0.lowercased() == wanted } }
            switch properties.properties[key] {
            case .text(let text), .date(let text): return text.lowercased() == wanted
            case .number(let number): return String(number) == value || (number.rounded() == number && String(Int(number)) == value)
            case .bool(let flag): return String(flag) == wanted
            case .list(let values): return values.contains { if case .text(let text) = $0 { text.lowercased() == wanted } else { false } }
            case nil: return false
            }
        }
        // The index reads the whole text, so each match is read again without its protected passages (M50.F2).
        let matching = await index.allProperties.filter { holds($0.properties) }.map(\.note)
        let sources = retrievalSources(sectionStore)
        var kept: [NoteID] = []
        for note in await sectionStore.holds(matching) {
            if let properties = await NotesRetrieval.open(note, from: sources), holds(properties) { kept.append(note) }
        }
        return kept.sorted { $0.relativePath < $1.relativePath }
    }

    /// "How many" answered from the index, among the notes AI may read (M50.8).
    func chatCount(_ question: String) async -> String? {
        guard let sectionStore else { return nil }
        await sectionBuild?.value
        return await NotesRetrieval.count(question, from: retrievalSources(sectionStore))
    }

    /// The passages a turn names, then the count a "how many" question asks for, worked out again here.
    func chatPassages(_ refs: [ChatPassageRef], question: String) async -> [AIContextNote] {
        var going = await chatPassages(refs)
        if let counted = await chatCount(question) { going.append(AIContextNote(title: "Count from the index", text: counted)) }
        return going
    }

    /// The passages a turn names, each read again from the section store by its hash and cut to its
    /// words, from notes the folder's rules let through as their text is now. A section that changed
    /// since the list showed it sends nothing.
    func chatPassages(_ refs: [ChatPassageRef]) async -> [AIContextNote] {
        guard let folder, let store, let sectionStore, !refs.isEmpty else { return [] }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        var going: [AIContextNote] = []
        for ref in refs {
            let id = NoteID(relativePath: ref.note)
            guard let note = try? await store.peek(id), workspace.refusal(note: id, text: note.text) == nil else { continue }
            // M50.F3: the section is found in the note as it is now, or a PDF page in the store, by its hash.
            let open = AskPassages.sections(of: AskPassages.withoutProtected(note.text)).filter { !$0.text.isEmpty }
            let now = open.first { SectionStore.hash($0.text) == ref.hash }.map { (heading: $0.heading, text: $0.text) }
            let page = await sectionStore.sections(of: id).first { $0.hash == ref.hash && $0.heading?.range(of: #", page \d+$"#, options: .regularExpression) != nil }.map { (heading: $0.heading, text: $0.text) }
            guard let section = now ?? page else { continue }
            going.append(AIContextNote(title: section.heading.map { "\(ref.note) › \($0)" } ?? ref.note, text: AskPassages.firstWords(of: section.text, max(1, ref.words)), note: id))
        }
        return going
    }

    /// The kinds of file Recognize Text reads, by extension.
    static let recognizable: Set<String> = ["png", "jpg", "jpeg", "heic", "heif", "gif", "tif", "tiff", "bmp", "webp", "pdf"]

    /// Recognize Text (M41.6): the image or PDF a note links, by the path its link names from the
    /// note's folder, read on this Mac off the main actor. A file outside the notes folder, of another
    /// kind, missing, or still in iCloud is not read, and the last starts its download.
    func recognizeText(note id: NoteID, path: String) async -> TextRecognized {
        guard let store, notes.contains(where: { $0.id == id }) else { return TextRecognized(problem: "Margin could not find that note.") }
        let named = path.removingPercentEncoding ?? path
        let folder = store.root.appendingPathComponent(id.relativePath).deletingLastPathComponent()
        let file = folder.appendingPathComponent(named).standardizedFileURL
        let root = store.root.standardizedFileURL.resolvingSymlinksInPath().path
        guard file.resolvingSymlinksInPath().path.hasPrefix(root + "/") else { return TextRecognized(problem: "Recognize Text reads only files in the notes folder.") }
        guard Self.recognizable.contains(file.pathExtension.lowercased()) else { return TextRecognized(problem: "Recognize Text reads images and PDFs.") }
        guard FileManager.default.fileExists(atPath: file.path) else { return TextRecognized(problem: "Margin has no file at \(named).") }
        guard ICloudFile(isDataless: isDataless, startDownload: startDownload).isHere(file) else { return TextRecognized(problem: "\(file.lastPathComponent) is still downloading from iCloud.") }
        do {
            let markdown = try await Task.detached(priority: .userInitiated) { try await RecognizeText.read(file) }.value
            return markdown.isEmpty ? TextRecognized(problem: "Margin found no text in \(file.lastPathComponent).") : TextRecognized(markdown: markdown)
        } catch {
            log.error("could not read text in \(file.lastPathComponent, privacy: .public): \(String(describing: error), privacy: .public)")
            return TextRecognized(problem: error.localizedDescription)
        }
    }

    /// Save Chat as Note (M41.5): the chat as a note in the scoped folder, named for the chat and
    /// numbered when the name is taken, each turn under who wrote it. The open note stays open.
    func saveChat(_ chat: Chat?) async -> ChatSaved {
        guard let chat else { return ChatSaved(problem: "Margin could not find that chat.") }
        guard !chat.turns.isEmpty else { return ChatSaved(problem: "This chat has no turns to save yet.") }
        guard let store else { return ChatSaved(problem: "Open a notes folder first.") }
        let turns = chat.turns.map { "**\($0.role == .user ? "You" : "Margin"):**\n\n\($0.text.trimmingCharacters(in: .whitespacesAndNewlines))" }
        let text = "# \(chat.title)\n\n" + turns.joined(separator: "\n\n") + "\n"
        do {
            let id = try await makeNote(title: chat.title, in: scope ?? "", text: text, store: store)
            await apply(FolderEvents(paths: [store.root.appendingPathComponent(id.relativePath).path], rescan: false), from: store)
            return ChatSaved(title: Self.title(of: id))
        } catch {
            log.error("could not save chat \(chat.id.uuidString, privacy: .public): \(String(describing: error), privacy: .public)")
            return ChatSaved(problem: "Margin could not save the chat. \(error.localizedDescription)")
        }
    }

    /// The notes a chat's list names, as they would go, and a row for each path. A folder's path
    /// ends in a slash and stands for each note listed under it. Each note is checked against the
    /// folder's rules here, and its protected passages go as placeholders, so the page's list
    /// decides nothing that leaves.
    func chatAdditions(_ paths: [String]) async -> (rows: [ChatAddition], notes: [AIContextNote]) {
        guard !paths.isEmpty else { return ([], []) }
        guard let folder, let store else { return (paths.map { ChatAddition(path: $0, words: 0, notes: 0, keptOut: 0, problem: "Open a notes folder first.") }, []) }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        let listed = notes.filter { !$0.isPlaceholder }.map(\.id).sorted { $0.relativePath < $1.relativePath }
        var rows: [ChatAddition] = []
        var going: [AIContextNote] = []
        var sent: Set<NoteID> = []
        for path in paths {
            let isFolder = path.hasSuffix("/")
            let ids = listed.filter { isFolder ? $0.relativePath.hasPrefix(path) : $0.relativePath == path }
            guard !ids.isEmpty else {
                rows.append(ChatAddition(path: path, words: 0, notes: 0, keptOut: 0, problem: isFolder ? "No notes are in \(path)." : "Margin has no such note."))
                continue
            }
            var row = ChatAddition(path: path, words: 0, notes: 0, keptOut: 0)
            var reason: String?
            var folderNotes: [AIContextNote] = []
            for id in ids {
                if id.isEncrypted {
                    row.keptOut += 1
                    reason = reason ?? Self.encryptedRefusal
                    continue
                }
                guard let note = try? await store.peek(id) else { continue }
                if let refusal = workspace.refusal(note: id, text: note.text) {
                    row.keptOut += 1
                    reason = reason ?? refusal
                    continue
                }
                let text = AskPassages.withoutProtected(note.text)
                row.words += text.split(whereSeparator: \.isWhitespace).count
                row.notes += 1
                folderNotes.append(AIContextNote(title: id.relativePath, text: text, note: id))
            }
            // M50.10: a folder too big for the provider's room is searched for each question instead.
            if isFolder, ChatRouter.folder(words: row.words, room: askRoom) == .searched {
                row.words = askRoom
                row.searched = true
            } else {
                // A note named twice, alone and in its folder, goes once.
                for note in folderNotes where note.note.map({ sent.insert($0).inserted }) == true { going.append(note) }
            }
            if row.notes == 0 {
                row.problem = isFolder
                    ? (row.keptOut > 0 ? "Each note in \(path) is kept out of AI." : "Margin could not read the notes in \(path).")
                    : reason ?? "Margin could not read this note."
            }
            rows.append(row)
        }
        return (rows, going)
    }

    /// Writes each accepted note over the bytes it was made from, and holds back any that changed.
    /// The rules are checked again, since the page chose the list. One undo covers what was written.
    func applyAcross(_ edits: [AcrossEdit]) async -> AcrossResult {
        guard let folder, let store else { return AcrossResult(applied: [], held: []) }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        var written: [AcrossUndo] = []
        var held: [AcrossHeld] = []
        for edit in edits {
            let name = edit.id.relativePath
            // A proposed note has no bytes to check, so it only ever lands on an empty path.
            if edit.digest.isEmpty {
                let folder = Self.folder(of: edit.id)
                if let reason = workspace.refusal(note: edit.id, text: edit.text) {
                    held.append(AcrossHeld(id: edit.id, reason: reason))
                } else if store.isEncryptedFolder(folder) {
                    held.append(AcrossHeld(id: edit.id, reason: "\(folder.isEmpty ? "The notes folder" : folder) keeps its notes encrypted, so AI writes no note there."))
                } else if let undo = try? await store.createNote(edit.id, text: edit.text) {
                    written.append(undo)
                } else {
                    held.append(AcrossHeld(id: edit.id, reason: "\(name) already exists, so Margin left it alone."))
                }
                continue
            }
            guard let note = try? await store.peek(edit.id) else {
                held.append(AcrossHeld(id: edit.id, reason: "Margin could not read \(name)."))
                continue
            }
            if let reason = workspace.refusal(note: edit.id, text: note.text) {
                held.append(AcrossHeld(id: edit.id, reason: reason))
                continue
            }
            do {
                let before = await store.authorship(of: edit.id)
                guard var undo = try await store.change(edit.id, to: edit.text, ifStill: Digest(hex: edit.digest)) else {
                    held.append(AcrossHeld(id: edit.id, reason: "\(name) changed on disk, so Margin left it alone."))
                    continue
                }
                // Undo puts the record back as it was (M26-P2-1), and the spans it held move with their text (M26-P2-2).
                undo.spans = before
                written.append(undo)
                if before != nil || edit.authorship != nil { await record(AuthorshipPlace.moved(before ?? [], from: note.text, into: edit.text) + (edit.authorship ?? []), of: edit.id, in: store) }
            } catch {
                log.error("could not change \(name, privacy: .public): \(String(describing: error), privacy: .public)")
                held.append(AcrossHeld(id: edit.id, reason: "Margin could not write \(name)."))
            }
        }
        if !written.isEmpty {
            lastAcross = written
            await apply(FolderEvents(paths: written.map { store.root.appendingPathComponent($0.note.relativePath).path }, rescan: false), from: store)
        }
        return AcrossResult(applied: written.map(\.note), held: held)
    }

    /// Restores every note of the last change across notes, except one changed since.
    func undoAcross() async -> AcrossResult {
        guard let store else { return AcrossResult(applied: [], held: []) }
        await flush()
        var restored: [NoteID] = []
        var held: [AcrossHeld] = []
        var left: [AcrossUndo] = []
        for record in lastAcross {
            if (try? await store.undo(record)) == true {
                restored.append(record.note)
                if record.previous != nil { try? await store.setAuthorship(record.spans ?? [], of: record.note) }
            } else {
                left.append(record)
                held.append(AcrossHeld(id: record.note, reason: "\(record.note.relativePath) changed since, so Margin left it alone."))
            }
        }
        lastAcross = left
        if !restored.isEmpty {
            await apply(FolderEvents(paths: restored.map { store.root.appendingPathComponent($0.relativePath).path }, rescan: false), from: store)
        }
        return AcrossResult(applied: restored, held: held)
    }

    /// A note's text and the digest of its bytes, for a base cell that edits it (M28.6). The open
    /// note is saved first, so the page reads what the user typed. A folder's AI rules do not
    /// apply, since the edit is the user's own.
    func readNote(_ id: NoteID) async -> NoteRead {
        guard let store else { return NoteRead(problem: "Margin could not read \(id.relativePath).") }
        guard await store.isNote(id) else { return NoteRead(problem: "\(id.relativePath) is not a note, so Margin left it alone.") }
        await flush()
        guard let note = try? await store.peek(id) else { return NoteRead(problem: "Margin could not read \(id.relativePath).") }
        if let reason = note.readOnlyReason { return NoteRead(problem: reason) }
        return NoteRead(text: note.text, digest: note.diskDigest.hex)
    }

    /// The note a hovered link names, for its preview (M24.23): a wikilink's target resolved as a
    /// click on it resolves, or a Markdown link's address read from the open note's folder, with
    /// the heading the link names. A heading alone names the open note.
    func peekLink(_ request: PeekLink) async -> LinkPeek {
        let parts = request.target.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false).map(String.init)
        let named = parts[0].trimmingCharacters(in: .whitespaces)
        var heading = parts.count > 1 && !parts[1].isEmpty ? parts[1] : nil
        let id: NoteID?
        if request.wikilink {
            id = named.isEmpty ? openNote : LinkRoute.wikilink(named, among: notes)
        } else {
            guard case .note(let found) = LinkRoute.decide(request.target, from: openNote, extensions: settings.extensions) else { return LinkPeek(problem: "That link opens outside Margin.") }
            id = found
            heading = heading.map { $0.removingPercentEncoding ?? $0 }
        }
        guard let id, let meta = notes.first(where: { $0.id == id }) else { return LinkPeek(problem: "No note is named \(named).") }
        let peek = await peekNote(id)
        guard let text = peek.text else { return LinkPeek(problem: peek.problem) }
        return LinkPeek(id: id, title: meta.title, text: text, heading: heading)
    }

    /// A note's text to show beside the draft (M24.171). A read-only note gives its text too, since
    /// nothing is written, and the open note is not saved first, since the page holds its own text.
    func peekNote(_ id: NoteID) async -> NotePeek {
        let name = id.relativePath
        guard let store else { return NotePeek(problem: "Margin could not read \(name).") }
        guard await store.isNote(id) else { return NotePeek(problem: "\(name) is not a note, so Margin cannot show it.") }
        do {
            return NotePeek(text: try await store.peek(id).text)
        } catch {
            let there = FileManager.default.fileExists(atPath: store.root.appendingPathComponent(name).path)
            return NotePeek(problem: there ? "Margin could not read \(name)." : "\(name) is no longer in the notes folder.")
        }
    }

    /// Writes a base cell's edit over the bytes the page read, and numbers it for Undo and Redo.
    func writeNote(_ write: WriteNote) async -> NoteWritten {
        let name = write.id.relativePath
        guard let store else { return NoteWritten(problem: "Margin could not write \(name).") }
        guard await store.isNote(write.id) else { return NoteWritten(problem: "\(name) is not a note, so Margin left it alone.") }
        await flush()
        do {
            guard let record = try await store.write(write.id, text: write.text, ifStill: Digest(hex: write.digest)) else {
                return NoteWritten(problem: "\(name) changed on disk, so Margin left it alone.")
            }
            lastNoteWrite += 1
            noteWrites.append((lastNoteWrite, record))
            if noteWrites.count > 100 { noteWrites.removeFirst(noteWrites.count - 100) }
            await apply(FolderEvents(paths: [store.root.appendingPathComponent(name).path], rescan: false), from: store)
            return NoteWritten(edit: lastNoteWrite)
        } catch {
            log.error("could not write \(name, privacy: .public): \(String(describing: error), privacy: .public)")
            return NoteWritten(problem: "Margin could not write \(name).")
        }
    }

    /// Undoes a base cell's edit, or with `redo` makes it again, while the note holds the other side.
    func undoNoteWrite(_ undo: UndoNoteWrite) async -> NoteWritten {
        guard let store, let record = noteWrites.first(where: { $0.edit == undo.edit })?.record else {
            return NoteWritten(problem: "Margin no longer holds this edit, so it left the note alone.")
        }
        await flush()
        guard (try? await store.swap(record, back: !undo.redo)) == true else {
            return NoteWritten(problem: "\(record.note.relativePath) changed since, so Margin left it alone.")
        }
        await apply(FolderEvents(paths: [store.root.appendingPathComponent(record.note.relativePath).path], rescan: false), from: store)
        return NoteWritten(edit: undo.edit)
    }

    /// A change across notes (M28.9), or text replaced across them (M24.20).
    enum BulkChange: Equatable, Sendable {
        case renameTag(from: String, to: String)
        case renameProperty(from: String, to: String)
        case setProperty(key: String, value: PropertyValue, notes: [NoteID])
        case replaceText(find: String, with: String, pattern: Bool = false)
    }

    /// The notes a change would touch, by path, which the sheet counts before anything changes.
    func notes(for change: BulkChange) async -> [NoteID] {
        switch change {
        case .renameTag(let from, _):
            let query = Query("tag:\(from)")
            return await index.notes { query.admits($0) }
        case .renameProperty(let from, _):
            return await index.notes { $0.properties[from] != nil }
        case .setProperty(_, _, let notes):
            return notes.sorted { $0.relativePath < $1.relativePath }
        case .replaceText(let find, _, let pattern):
            if find.isEmpty { return [] }
            // A pattern counts diacritics, which the index's folded text has lost, so it reads every note.
            return pattern ? notes.map(\.id).sorted { $0.relativePath < $1.relativePath } : await index.notes(holding: [find])
        }
    }

    /// Writes the change into each note it touches, over the bytes it read, and keeps the set for one
    /// undo. Each note changes only that key, and one that cannot take it is held back with the reason.
    func apply(_ change: BulkChange) async -> AcrossResult {
        guard let store else { return AcrossResult(applied: [], held: []) }
        // Saved first, so text typed in the open note is among the notes the change touches. The
        // index hears of a save from the watcher, later, so it reads the open note now.
        if await flush()?.outcome == .written, let openNote {
            await apply(FolderEvents(paths: [store.root.appendingPathComponent(openNote.relativePath).path], rescan: false), from: store)
        }
        let targets = await notes(for: change)
        let finder: TextReplace.Finder? = if case .replaceText(let find, _, let pattern) = change { TextReplace.Finder(find, pattern: pattern) } else { nil }
        var written: [NoteWriteRecord] = []
        var held: [AcrossHeld] = []
        for id in targets {
            let name = id.relativePath
            guard let note = try? await store.peek(id) else {
                held.append(AcrossHeld(id: id, reason: "Margin could not read \(name)."))
                continue
            }
            if let reason = note.readOnlyReason {
                held.append(AcrossHeld(id: id, reason: reason))
                continue
            }
            let next: String?
            switch change {
            case .renameTag(let from, let to):
                next = TagRewrite.rename(note.text, from: from, to: to)
            case .renameProperty(let from, let to):
                next = FrontMatterWriter.rename(note.text, from: from, to: to)
                if next == nil, NoteProperties.read(note.text).properties[to] != nil {
                    held.append(AcrossHeld(id: id, reason: "\(name) already has \(to), so Margin left it alone."))
                    continue
                }
            case .setProperty(let key, let value, _):
                next = FrontMatterWriter.set(note.text, key: key, value: value)
                if next == nil {
                    held.append(AcrossHeld(id: id, reason: "\(name) keeps its front matter in TOML, so Margin left it alone."))
                    continue
                }
            case .replaceText(_, let replacement, let pattern):
                guard let finder else { continue }
                guard let edits = TextReplace.edits(finder, in: note.text, with: replacement, before: pattern ? ContinuousClock.now + replaceTimeLimit : nil) else {
                    held.append(AcrossHeld(id: id, reason: "The pattern took too long in \(name), so Margin left it alone."))
                    continue
                }
                next = TextReplace.replaced(note.text, edits: edits)
            }
            guard let next, next != note.text else { continue }
            do {
                guard let record = try await store.write(id, text: next, ifStill: note.diskDigest) else {
                    held.append(AcrossHeld(id: id, reason: "\(name) changed on disk, so Margin left it alone."))
                    continue
                }
                written.append(record)
            } catch {
                log.error("could not write \(name, privacy: .public): \(String(describing: error), privacy: .public)")
                held.append(AcrossHeld(id: id, reason: "Margin could not write \(name)."))
            }
        }
        if !written.isEmpty {
            lastBulk = written
            await apply(FolderEvents(paths: written.map { store.root.appendingPathComponent($0.note.relativePath).path }, rescan: false), from: store)
        }
        return AcrossResult(applied: written.map(\.note), held: held)
    }

    /// Puts back every note of the last change across notes, except one changed since.
    func undoBulk() async -> AcrossResult {
        guard let store else { return AcrossResult(applied: [], held: []) }
        await flush()
        var restored: [NoteID] = []
        var held: [AcrossHeld] = []
        var left: [NoteWriteRecord] = []
        for record in lastBulk {
            if (try? await store.swap(record, back: true)) == true {
                restored.append(record.note)
            } else {
                left.append(record)
                held.append(AcrossHeld(id: record.note, reason: "\(record.note.relativePath) changed since, so Margin left it alone."))
            }
        }
        lastBulk = left
        if !restored.isEmpty {
            await apply(FolderEvents(paths: restored.map { store.root.appendingPathComponent($0.relativePath).path }, rescan: false), from: store)
        }
        return AcrossResult(applied: restored, held: held)
    }

    /// Why the sheet cannot make this change, or nil when it can.
    static func problem(with change: BulkChange) -> String? {
        switch change {
        case .renameTag(let from, let to):
            var name = to.trimmingCharacters(in: .whitespaces)
            if name.hasPrefix("#") { name.removeFirst() }
            if name.isEmpty { return "Name the new tag." }
            if !name.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" || $0 == "/" }) { return "A tag holds letters, digits, _, - and /, so \"\(to)\" cannot be one." }
            if FoldedText.fold(name) == FoldedText.fold(from) { return "The new name is the old one." }
            return nil
        case .renameProperty(let from, let to):
            let name = to.trimmingCharacters(in: .whitespaces)
            if name.isEmpty { return "Name the new property." }
            if name == "tags" { return "tags holds a note's tags, so Rename Tag changes those." }
            if name == from { return "The new name is the old one." }
            return nil
        case .setProperty(let key, _, _):
            let name = key.trimmingCharacters(in: .whitespaces)
            if name.isEmpty { return "Name the property." }
            if name == "tags" { return "tags holds a note's tags, so Rename Tag changes those." }
            return nil
        case .replaceText(let find, let replacement, let pattern):
            if find.isEmpty { return "Type the text to find." }
            if pattern, TextReplace.Finder(find, pattern: true) == nil { return SearchProblem.invalidPattern.words }
            if find == replacement { return "The replacement is the text found." }
            return nil
        }
    }

    /// The notes Replace in Notes would change, each with its changed lines, read before anything
    /// is written. A note that opens read-only is left out, as Replace holds it back. A newer
    /// preview cancels this one, which stops between notes.
    /// How long a pattern may run, across the notes in a preview and in each note on Replace,
    /// as long as a search's (M24.191).
    var replaceTimeLimit: Duration = .seconds(1)

    /// The notes Replace in Notes would change, each with its changed lines, read before anything
    /// is written. A note that opens read-only is left out, as Replace holds it back. A newer
    /// preview cancels this one, which stops between notes. A pattern that does not compile, or
    /// is still running at the limit, gives no notes and says so (M24.201).
    func replacePreview(_ find: String, with replacement: String, pattern: Bool = false) async -> ReplacePreview {
        guard let store else { return ReplacePreview(notes: []) }
        guard let finder = TextReplace.Finder(find, pattern: pattern) else { return ReplacePreview(notes: [], problem: .invalidPattern) }
        let deadline = pattern ? ContinuousClock.now + replaceTimeLimit : nil
        var found: [ReplacePreview.Note] = []
        for id in await notes(for: .replaceText(find: find, with: replacement, pattern: pattern)) {
            if Task.isCancelled { break }
            guard let note = try? await store.peek(id), note.readOnlyReason == nil else { continue }
            guard let edits = TextReplace.edits(finder, in: note.text, with: replacement, before: deadline) else { return ReplacePreview(notes: [], problem: .patternTooSlow) }
            guard !edits.isEmpty else { continue }
            let title = notes.first { $0.id == id }?.title ?? ((id.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
            found.append(ReplacePreview.Note(id: id, title: title, count: edits.count, lines: TextReplace.lines(of: note.text, edits: edits)))
        }
        return ReplacePreview(notes: found)
    }

    /// The folder's saved commands. With AI off nothing here runs.
    func sendSavedCommands() async {
        guard settings.aiChoice != .off else { return }
        let list = await savedCommands()
        // M41.19: each command's own model and its price go along, so the page's estimate is that model's.
        let workspace: AIWorkspace? = if let folder { await Task.detached { AIWorkspace.read(root: folder) }.value } else { nil }
        let models = workspace.map { CommandModels.table(saved: list, workspace: $0, choice: settings.aiChoice) } ?? []
        _ = try? await editor.send(.savedCommands(SavedCommands(list: list.map(\.row), models: models.isEmpty ? nil : models)))
    }

    /// The snippets file the page holds. The same one is not sent twice, so a folder with no file
    /// sends nothing unless it has to clear the last folder's.
    private var snippetsSent = SnippetsFile()

    /// Reads the folder's snippets file and its templates. Tests replace them to hold a read back.
    var readSnippets: @Sendable (URL) -> SnippetsFile = NoteSnippets.read
    var readTemplates: @Sendable (URL) -> [TemplateRow] = NoteTemplates.read
    /// How many reads of each have begun, so only the newest one's answer is sent.
    private var snippetReads = 0
    private var templateReads = 0

    /// The schema file the page holds. The same one is not sent twice, as with the snippets file.
    private var schemaSent = SnippetsFile()
    var readSchemaFile: @Sendable (URL) -> SnippetsFile = NoteSchemaFile.read
    private var schemaReads = 0

    /// The hooks file the page holds. The same one is not sent twice, as with the snippets file.
    private var hooksSent = SnippetsFile()
    var readHooksFile: @Sendable (URL) -> SnippetsFile = NoteHooks.read
    private var hookReads = 0

    /// The folder's `.margin/hooks.json`, for the page to read and run (M32.7). A page that just reloaded holds none.
    func sendHooks(reloaded: Bool = false) async {
        if reloaded { hooksSent = SnippetsFile() }
        hookReads += 1
        let mine = hookReads
        var file = SnippetsFile()
        let read = readHooksFile
        if let folder { file = await Task.detached { read(folder) }.value }
        // A read that began before a later one holds older text, whichever finishes first.
        guard mine == hookReads, file != hooksSent else { return }
        hooksSent = file
        _ = try? await editor.send(.hooks(file))
    }

    struct NoFolder: LocalizedError {
        var errorDescription: String? { "Choose a notes folder first." }
    }

    /// The folder's `.margin/schema.json` for Open Schema Settings (M39.4), made with the defaults
    /// when the folder has none. It is not a note, so the list never shows it.
    func schemaSettings() async throws -> String {
        guard let folder else { throw NoFolder() }
        return try await Task.detached { try NoteSchemaFile.openForEditing(root: folder) }.value
    }

    /// Writes the edited file and sends it to the page now, without waiting for the folder watcher.
    func saveSchemaSettings(_ text: String) async throws {
        guard let folder else { throw NoFolder() }
        try await Task.detached { try NoteSchemaFile.save(text, root: folder) }.value
        await sendSchemaConfig()
    }

    /// The folder's `.margin/schema.json`, for the page to read. A page that just reloaded holds none.
    func sendSchemaConfig(reloaded: Bool = false) async {
        if reloaded { schemaSent = SnippetsFile() }
        schemaReads += 1
        let mine = schemaReads
        var file = SnippetsFile()
        let read = readSchemaFile
        if let folder { file = await Task.detached { read(folder) }.value }
        // A read that began before a later one holds older text, whichever finishes first.
        guard mine == schemaReads, file != schemaSent else { return }
        schemaSent = file
        _ = try? await editor.send(.schemaConfig(file))
    }

    /// The CSS of the folder theme the page holds. Nil until one is sent, so a page with no folder
    /// theme hears nothing, and a page that reloaded holds none again.
    private var ownThemeSent: String?
    private var ownThemeReads = 0
    /// Reads an export template's CSS by name from the folder. Tests replace it to see where it runs.
    var readExportTemplate: @Sendable (String, URL?) -> String = { name, folder in ExportTemplates.css(named: name, in: folder) }
    /// Reads a theme's CSS by name from the folder. Tests replace it to hold a read back.
    var readOwnTheme: @Sendable (String, URL) -> String = { name, folder in OwnThemes.css(named: name, in: folder) }

    /// The folder theme Settings names, for the page (M24.371). An empty one gives the built-in back.
    func sendOwnTheme(reloaded: Bool = false) async {
        if reloaded { ownThemeSent = nil }
        ownThemeReads += 1
        let mine = ownThemeReads
        var css = ""
        let read = readOwnTheme
        if let name = settings.ownTheme, let folder { css = await Task.detached { read(name, folder) }.value }
        // A read that began before a later one holds older CSS, whichever finishes first.
        guard mine == ownThemeReads, css != (ownThemeSent ?? "") else { return }
        ownThemeSent = css
        _ = try? await editor.send(.ownTheme(OwnTheme(css: css)))
    }

    /// The folder's `.margin/snippets.json`, for the page to read. A page that just reloaded holds none.
    func sendSnippets(reloaded: Bool = false) async {
        if reloaded { snippetsSent = SnippetsFile() }
        snippetReads += 1
        let mine = snippetReads
        var file = SnippetsFile()
        let read = readSnippets
        if let folder { file = await Task.detached { read(folder) }.value }
        // A read that began before a later one holds older text, whichever finishes first.
        guard mine == snippetReads, file != snippetsSent else { return }
        snippetsSent = file
        _ = try? await editor.send(.snippets(file))
    }

    /// The templates the page holds. The same list is not sent twice, so a page that holds none gets no
    /// empty list, and a folder with none clears what the last folder left.
    private var templatesSent: [TemplateRow] = []

    /// The folder's templates, for the slash menu. A page that just reloaded holds none.
    func sendTemplates(reloaded: Bool = false) async {
        if reloaded { templatesSent = [] }
        templateReads += 1
        let mine = templateReads
        var list: [TemplateRow] = []
        let read = readTemplates
        if let folder { list = await Task.detached { read(folder) }.value }
        guard mine == templateReads, list != templatesSent else { return }
        templatesSent = list
        _ = try? await editor.send(.templates(Templates(list: list)))
    }

    private func savedCommands() async -> [AISavedCommand] {
        guard let folder else { return [] }
        return await Task.detached { AISavedCommand.read(root: folder) }.value
    }

    func savedCommand(_ id: String) async -> AISavedCommand? {
        await savedCommands().first { $0.id == id }
    }

    /// The model a run's command names, read fresh from its saved file or `.margin/ai.json`, when the
    /// chosen provider offers it (M41.19).
    func namedModel(for run: AIRun) async -> String? {
        guard let folder else { return nil }
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        let saved = run.command.hasPrefix(AISavedCommand.prefix) ? await savedCommand(run.command) : nil
        return CommandModels.named(run.command, saved: saved, workspace: workspace, choice: settings.aiChoice)
    }

    /// A palette command the page runs, from the ⋯ menu that Settings added it to (M24.602).
    func runPageCommand(_ id: String) async {
        _ = try? await editor.send(.runCommand(RunCommand(name: id)))
    }

    /// Asks a name for the commands Record Macro kept, writes the macro, and sends the folder's
    /// macros to the page (M32.6). `ask` gets the number of commands and gives nil for Cancel.
    func saveMacro(_ request: SaveMacro, ask: (Int) async -> String?) async -> MacroSaved {
        guard let folder else { return MacroSaved(problem: "Choose a notes folder first.") }
        guard let name = await ask(request.commands.count) else { return MacroSaved() }
        do {
            try MacroFolder.save(request.commands, named: name, in: folder)
        } catch let refusal as MacroFolder.Refusal {
            return MacroSaved(problem: refusal.reason)
        } catch {
            return MacroSaved(problem: "Margin could not write the macro. \(error.localizedDescription)")
        }
        await sendMacros()
        return MacroSaved(name: name)
    }

    /// The folder's macros, which join the page's palette.
    func sendMacros() async {
        let list = folder.map { MacroFolder.list(in: $0) } ?? []
        _ = try? await editor.send(.macros(Macros(list: list)))
    }

    /// The selection popover's shown buttons in their order, as Settings' Format Bar keeps them (M24.601).
    func sendFormatBar() async {
        _ = try? await editor.send(.formatBar(FormatBarIDs(ids: settings.formatBar.filter(\.shown).map(\.id))))
    }

    /// Native's rows of the command table. The page keeps them until it reloads.
    func sendCommands() async {
        _ = try? await editor.send(.commands(Commands(list: NativeCommands.all())))
    }

    /// Whether the page holds definitions text, so a folder without a definitions note clears it.
    private var definitionsShown = false

    /// The definitions note's path in the notes folder, nil when none is picked in this folder.
    var definitionsNote: String? {
        guard let path = settings.calcDefinitions, let folder, settings.calcDefinitionsFolder == PinStore.key(for: folder) else { return nil }
        return path
    }

    /// Takes a file chosen in Settings as the definitions note when it is a note in the notes folder,
    /// or says why not.
    func pickDefinitions(_ url: URL) async -> String? {
        let problem = "Choose a note inside the notes folder."
        guard let folder else { return problem }
        let base = folder.standardizedFileURL.resolvingSymlinksInPath().path + "/"
        let path = url.standardizedFileURL.resolvingSymlinksInPath().path
        guard path.hasPrefix(base), settings.extensions.subtracting(["base"]).contains(url.pathExtension.lowercased()) else { return problem }
        await setDefinitions(String(path.dropFirst(base.count)).precomposedStringWithCanonicalMapping)
        return nil
    }

    /// Picks the definitions note, or none, and sends its text to the page (M14.13).
    func setDefinitions(_ path: String?) async {
        settings.calcDefinitions = path
        settings.calcDefinitionsFolder = path == nil ? nil : folder.map(PinStore.key(for:))
        await sendDefinitions(cleared: path == nil)
    }

    /// The definitions note's text for the page, empty when it cannot be read. A page starts with
    /// none, so with no note picked this sends only when the pick was just cleared.
    func sendDefinitions(cleared: Bool = false) async {
        guard let path = definitionsNote else {
            if cleared {
                definitionsShown = false
                _ = try? await editor.send(.calcDefinitions(CalcDefinitions(text: "")))
            }
            return
        }
        let text = if let store, let note = try? await store.read(NoteID(relativePath: path)) { note.text } else { "" }
        definitionsShown = !text.isEmpty
        _ = try? await editor.send(.calcDefinitions(CalcDefinitions(text: text)))
    }

    /// Sends the settings to the page, at launch and after the page reloads.
    func sendSettings() async {
        _ = try? await editor.send(.setSettings(SetSettings(settings: editorSettings)))
    }

    enum PasteError: LocalizedError {
        case noFolder, unreadable, tooLarge
        var errorDescription: String? {
            switch self {
            case .noFolder: "Choose a notes folder first."
            case .unreadable: "The pasted image could not be read."
            case .tooLarge: "Margin pastes images up to 20 MB."
            }
        }
    }

    /// Whether the notes folder has a folder of this name at its top, in any case, that holds notes,
    /// which an attachments folder of that name would hide (M8-P2-2).
    func holdsNotes(in name: String) -> Bool {
        let folder = name.lowercased() + "/"
        return notes.contains { $0.id.relativePath.lowercased().hasPrefix(folder) }
    }

    /// Writes a pasted or dropped image into the attachments folder and returns its path from the root.
    func pasteImage(_ image: PasteImage) async throws -> PasteImageResult {
        guard let store else { throw PasteError.noFolder }
        guard let data = Data(base64Encoded: image.base64), !data.isEmpty else { throw PasteError.unreadable }
        // The page stops a larger one before it crosses the bridge, and native holds to the same size (M10-P3-5).
        guard data.count <= HTMLDocument.largestInlinedImage else { throw PasteError.tooLarge }
        return PasteImageResult(relativePath: try await store.writeAttachment(data, mime: image.mime, at: now()))
    }

    /// The image kinds Insert Image… takes, by file extension, as the attachments folder takes them.
    static let imageKinds = ["png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "webp": "image/webp", "heic": "image/heic", "tif": "image/tiff", "tiff": "image/tiff"]

    enum InsertImageError: LocalizedError, Equatable {
        case notAnImage, unreadable
        var errorDescription: String? {
            switch self {
            case .notAnImage: "Margin takes PNG, JPEG, GIF, WebP, HEIC and TIFF images."
            case .unreadable: "Margin could not read that image."
            }
        }
    }

    /// Insert Image… (M24.58): writes the chosen image into the attachments folder as a pasted one
    /// is written, and has the page put its link in at the caret.
    func insertImage(from url: URL) async throws {
        guard let store else { throw PasteError.noFolder }
        guard let mime = Self.imageKinds[url.pathExtension.lowercased()] else { throw InsertImageError.notAnImage }
        guard let data = try? Data(contentsOf: url), !data.isEmpty else { throw InsertImageError.unreadable }
        let path = try await store.writeAttachment(data, mime: mime, at: now())
        _ = try await editor.send(.runCommand(RunCommand(name: "insertImage", text: path)))
    }

    struct ImportFailed: LocalizedError {
        var errorDescription: String? { "The editor did not answer, so nothing was imported." }
    }

    /// Import Document (M24.10). Native reads the file, the page turns its HTML into Markdown, and
    /// the new note opens with a callout that says what was not kept and links to the original,
    /// which is copied into the attachments folder with the document's images. A plain text file
    /// becomes a note as it is. The note lands in the folder the list shows, and is opened.
    @discardableResult
    func importDocument(_ url: URL) async throws -> NoteID {
        guard let store else { throw PasteError.noFolder }
        var isFolder: ObjCBool = false
        let kind = url.pathExtension.lowercased()
        if kind == "enex" { return try await importEvernote(url) }
        // An RTFD document is a folder too, and is a document.
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &isFolder), kind == "zip" || kind == "textpack" || (isFolder.boolValue && kind != "rtfd") {
            return try await migrate(url)
        }
        let document = try DocumentImporter.read(url)
        let folder = scope ?? ""
        var text = document.body
        if document.reader != .plainText {
            guard let answer = try await editor.send(.convertDocument(ConvertDocument(html: document.body))) else { throw ImportFailed() }
            let converted = try decodeReply(ConvertedDocument.self, from: answer)
            var markdown = document.reader == .word ? WordDocument.footnoted(converted.markdown) : converted.markdown
            for (index, image) in document.images.enumerated() {
                let path = try await store.writeAttachment(image.data, mime: image.mime, at: now())
                markdown = markdown.replacingOccurrences(of: "(margin-import:\(index))", with: "(\(ImportReport.link(fromFolder: folder, to: path)))")
            }
            let original = ImportReport.link(fromFolder: folder, to: try await store.keepOriginal(url))
            text = ImportReport.callout(file: url.lastPathComponent, original: original, document: document, pageLosses: converted.losses) + "\n\n" + markdown + "\n"
        }
        let id = try await makeNote(title: url.deletingPathExtension().lastPathComponent, in: folder, text: text, store: store)
        await apply(FolderEvents(paths: [store.root.appendingPathComponent(id.relativePath).path], rescan: false), from: store)
        await open(id)
        return id
    }

    /// Import… for an Evernote export (M24.111). Each note's content goes through the page's converter
    /// and lands in a new folder named for the file, with its tags in front matter, its file dated as
    /// Evernote last changed it, and its resources in the attachments folder. Returns the note that
    /// says what came, which is left open.
    func importEvernote(_ url: URL) async throws -> NoteID {
        guard let store else { throw PasteError.noFolder }
        let scratch = FileManager.default.temporaryDirectory.appendingPathComponent("margin-enex-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: scratch) }
        let notes = try EvernoteExport.read(url, scratch: scratch)
        guard !notes.isEmpty else { throw NothingToImport() }
        let name = url.deletingPathExtension().lastPathComponent
        var folder: String?
        var written = 0, images = 0, files = 0, encrypted = 0, noteLinks = 0
        var losses: [ImportLoss] = []
        var unread: [String] = []
        for note in notes {
            let prepared = EvernoteExport.html(of: note)
            guard let answer = try await editor.send(.convertDocument(ConvertDocument(html: prepared.html))), let converted = try? decodeReply(ConvertedDocument.self, from: answer) else {
                unread.append(note.title)
                continue
            }
            // The folder is made when the first note is ready, so an export the page cannot read leaves nothing behind.
            let into: String
            if let folder { into = folder } else { into = try await store.makeFolder(named: name, in: scope ?? "") }
            folder = into
            var markdown = converted.markdown
            for index in prepared.images + prepared.files {
                let link = ImportReport.link(fromFolder: into, to: try await store.keepOriginal(note.resources[index].file))
                markdown = markdown.replacingOccurrences(of: "(margin-import:\(index))", with: "(\(link))").replacingOccurrences(of: "(margin-file:\(index))", with: "(\(link))")
            }
            let id = try await makeNote(title: note.title, in: into, text: EvernoteExport.finished(markdown, tags: note.tags) + "\n", store: store)
            if let date = note.updated ?? note.created { try await store.setModified(id, date) }
            written += 1
            images += prepared.images.count
            files += prepared.files.count
            encrypted += prepared.encrypted
            noteLinks += prepared.noteLinks
            losses += converted.losses
        }
        guard let folder else { throw ImportFailed() }
        let report = try await store.freeBase(NoteName.clean("Imported from \(name)"), in: folder) + ".md"
        try await store.writeImported(Data(EvernoteExport.report(name: name, notes: written, images: images, files: files, losses: losses, encrypted: encrypted, noteLinks: noteLinks, unread: unread).utf8), at: report, under: folder)
        let id = NoteID(relativePath: folder + "/" + report)
        await apply(FolderEvents(paths: [], rescan: true), from: store)
        await open(id)
        return id
    }

    struct NothingToImport: LocalizedError {
        var errorDescription: String? { "Margin found no note in it to bring in." }
    }

    /// Import… for a folder, a zip, a TextBundle or a TextPack (M24.11). A folder or a zip becomes a
    /// new folder where the list is, with its tree kept, and a note in it says what came. A bundle
    /// becomes a note beside a folder of its assets. Returns the note that is left open.
    func migrate(_ url: URL) async throws -> NoteID {
        guard let store else { throw PasteError.noFolder }
        let kind = url.pathExtension.lowercased()
        let bundle = kind == "textbundle" || kind == "textpack"
        let folder = scope ?? ""
        let name = url.deletingPathExtension().lastPathComponent
        let source = try kind == "zip" || kind == "textpack" ? MigrationSource.zip(url) : MigrationSource.folder(url)
        // Each path as the plan sees it, and as the source reads it.
        var origins: [String: String] = [:]
        if bundle {
            // A pack holds the bundle as a folder, and a bundle that was chosen is the folder itself. Its note and its assets take one name that is free where they land.
            let inside = source.paths.map { path -> (base: String?, rest: [String]) in
                let names = path.components(separatedBy: "/")
                guard let at = names.firstIndex(where: { $0.lowercased().hasSuffix(".textbundle") }) else { return (nil, names) }
                return (String(names[at].dropLast(11)), Array(names[(at + 1)...]))
            }
            let free = try await store.freeBase(NoteName.clean(inside.compactMap(\.base).first ?? name), in: folder)
            for (path, file) in zip(source.paths, inside) { origins["\(free).textbundle/\(file.rest.joined(separator: "/"))"] = path }
        } else {
            for path in source.paths { origins[path] = path }
        }
        let plan = Migration.plan(Array(origins.keys))
        guard plan.moves.contains(where: \.isNote) else { throw NothingToImport() }
        let destination = bundle ? folder : try await store.makeFolder(named: name, in: folder)
        var links = 0
        var missing: [(note: String, link: String)] = []
        for move in plan.moves {
            guard let origin = origins[move.from] else { continue }
            var data = try source.read(origin)
            if move.isNote {
                let decoded = TextCodec.decode(data)
                // A note that is neither UTF-8 nor UTF-16 is copied as it is, and so is one whose links all hold.
                if decoded.readOnlyReason == nil {
                    let settled = plan.settled(decoded.text, of: move)
                    links += settled.links
                    missing += settled.missing.map { (move.to, $0) }
                    if settled.links > 0 { data = TextCodec.encode(settled.text, as: decoded.shape) }
                }
            }
            try await store.writeImported(data, at: move.to, under: destination)
        }
        var opened = plan.moves.first(where: \.isNote)?.to ?? ""
        if !bundle {
            let notes = plan.moves.filter(\.isNote).count
            let left = (plan.left + source.skipped).sorted()
            opened = try await store.freeBase(NoteName.clean("Imported from \(name)"), in: destination) + ".md"
            let report = Migration.report(name: name, notes: notes, others: plan.moves.count - notes, renamed: plan.renamed, links: links, missing: missing, left: left)
            try await store.writeImported(Data(report.utf8), at: opened, under: destination)
        }
        let id = NoteID(relativePath: destination.isEmpty ? opened : destination + "/" + opened)
        await apply(FolderEvents(paths: [], rescan: true), from: store)
        await open(id)
        return id
    }

    /// Every note, sorted by path, for `[[` completion.
    var noteIDs: [NoteID] { notes.map(\.id).sorted { $0.relativePath < $1.relativePath } }

    /// Editor only, editor and preview, or preview only: ⌘1, ⌘2 and ⌘3. It outlives note switches.
    private(set) var mode: EditorMode = .edit

    /// Called when the mode changes, so the editor header can show it.
    var onModeChanged: ((EditorMode) -> Void)?

    func setMode(_ mode: EditorMode) async {
        self.mode = mode
        onModeChanged?(mode)
        _ = try? await editor.send(.setMode(SetMode(mode: mode)))
    }

    /// Shows the open note again under a new opening, read from disk, after the page reloaded.
    /// Notes whose HTML blocks draw without their scripts until Margin opens again (M38.F1).
    private(set) var heldNotes: Set<NoteID> = []

    /// The open note's HTML blocks draw without their scripts until Margin opens again, since one
    /// stopped the page answering (M38.F1).
    func holdScriptsOfOpenNote() {
        if let openNote { heldNotes.insert(openNote) }
    }

    private func holdsScripts(_ id: NoteID) -> Bool? {
        heldNotes.contains(id) ? true : nil
    }

    func reopen() async {
        guard let id = openNote, let store else { return }
        do {
            let note = try await editorRead(id, in: store)
            epoch += 1
            let authorship = await store.authorship(of: id)
            try await editor.send(.openDocument(OpenDocument(id: id, epoch: epoch, text: note.text, profile: settings.defaultProfile, readOnly: note.readOnlyReason, authorship: authorship, holdScripts: holdsScripts(id))))
            // A reloaded page starts in edit mode.
            if mode != .edit { _ = try? await editor.send(.setMode(SetMode(mode: mode))) }
            backlinksSent = nil
            await sendBacklinks()
        } catch {
            log.error("could not show \(id.relativePath, privacy: .public) again: \(String(describing: error), privacy: .public)")
        }
    }

    /// Shows a file selected in Finder. Tests replace it.
    var reveal: @MainActor (URL) -> Void = { NSWorkspace.shared.activateFileViewerSelecting([$0]) }

    /// Puts text on the general pasteboard. Tests replace it.
    var copyText: @MainActor (String) -> Void = { text in
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    /// Opens a folder in Finder. Tests replace it.
    var openInFinder: @MainActor (URL) -> Void = { NSWorkspace.shared.open($0) }

    /// Open Notes Folder in Finder, from the status item menu.
    func openNotesFolder() {
        if let folder { openInFinder(folder) }
    }

    /// ⌘⇧R: the open note's file, selected in a Finder window.
    func revealOpenNote() {
        if let id = openNote { reveal(id) }
    }

    /// Reveal in Finder from a row's menu, and ⌘⇧R.
    func reveal(_ id: NoteID) {
        guard let store else { return }
        reveal(store.root.appendingPathComponent(id.relativePath))
    }

    /// Copy Wikilink from a row's menu.
    func copyWikilink(_ id: NoteID) {
        copyText(LinkRoute.wikilinkText(for: id, among: notes))
    }

    /// Opens a web or mail link in its default app. Tests replace it.
    var openExternally: @MainActor (URL) -> Void = { _ = NSWorkspace.shared.open($0) }

    /// Follows a link clicked in the preview, as ⌘-click in the editor does. A note link opens only
    /// a note the index knows.
    func openLink(_ href: String) async {
        if href.lowercased().hasPrefix("repo:") { return await openRepoLink(String(href.dropFirst(5))) }
        switch LinkRoute.decide(href, from: openNote, extensions: settings.extensions) {
        case .external(let url):
            openExternally(url)
        case .note(let id) where notes.contains { $0.id == id }:
            await open(id)
        case .note(let id):
            log.notice("no note at \(id.relativePath, privacy: .public) for a link")
        case .none:
            log.notice("a link went nowhere")
        }
    }

    /// Follows a wikilink clicked in the preview, and creates its note when `create` is set and none matches.
    func openWikiLink(_ target: String, create: Bool) async {
        if let id = LinkRoute.wikilink(target, among: notes) {
            await open(id)
        } else if create, let title = LinkRoute.newNoteTitle(for: target) {
            await self.create(title: title, in: "")
        }
    }

    /// Writes an empty note named from `title` in `folder`, or else the scoped folder, numbered
    /// when the name is taken, puts it in the list at once, and opens it. A missing wikilink's
    /// note goes to the top of the notes folder, as the spec says. With a template, the page then
    /// puts it into the open note, since the page holds the templates and fills their fields.
    @discardableResult
    func create(title: String, in folder: String? = nil, template: String? = nil) async -> NoteID? {
        guard let store else { return nil }
        do {
            let id = try await makeNote(title: title, in: folder ?? scope ?? "", text: "", store: store)
            await apply(FolderEvents(paths: [store.root.appendingPathComponent(id.relativePath).path], rescan: false), from: store)
            await open(id)
            if let template { _ = try? await editor.send(.runCommand(RunCommand(name: "insertTemplate", text: template))) }
            return id
        } catch {
            log.error("could not create \(title, privacy: .public): \(String(describing: error), privacy: .public)")
            await notify("Margin could not create \"\(title)\". \(error.localizedDescription)")
            return nil
        }
    }

    /// Notes New Tab made that have not been left yet (M41.F6).
    private var blankNotes: Set<NoteID> = []

    /// New Tab, from the owner on 2026-11-20: a blank note, the one ⌘N then Return makes, opened in the tab the page just added.
    func newBlankNote() async {
        if let id = await create(title: "") { blankNotes.insert(id) }
    }

    /// A note New Tab made goes to the Trash when it is left with no bytes, as Apple Notes drops an
    /// empty note, so a tab opened and moved on from leaves no empty file. Once left with text it is
    /// the user's, so emptying it later keeps it.
    private func dropIfBlank(_ id: NoteID, in store: NoteStore) async {
        guard blankNotes.remove(id) != nil else { return }
        let url = store.root.appendingPathComponent(id.relativePath)
        guard let size = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? Int, size == 0 else { return }
        do {
            _ = try await store.trash(id)
        } catch {
            log.error("could not move the blank note \(id.relativePath, privacy: .public) to the Trash: \(String(describing: error), privacy: .public)")
            return
        }
        log.notice("moved the blank note \(id.relativePath, privacy: .public) to the Trash")
        await apply(FolderEvents(paths: [url.path], rescan: false), from: store)
    }

    /// Moves files to the Trash. Tests and e2e runs pass one that keeps them out of the user's Trash.
    var trashItem: @Sendable (URL) throws -> URL = NoteStore.systemTrash

    /// A note in the Trash, with what Undo needs to bring it back.
    struct Trashed: Equatable, Sendable {
        let id: NoteID
        let title: String
        let location: URL
    }

    /// Moves `id` to the Trash. When it was open, the next note in the list opens, or the one
    /// before it, and the editor goes back to its empty state when none is left. The open note is
    /// saved first, then let go, so a late save cannot write it back.
    func trash(_ id: NoteID) async -> Trashed? {
        guard let store else { return nil }
        let wasOpen = openNote == id
        if wasOpen, await flush()?.outcome == .failed {
            log.error("kept \(id.relativePath, privacy: .public) open, because its unsaved text could not be written")
            return nil
        }
        let order = results.map(\.id)
        let title = notes.first { $0.id == id }?.title ?? ((id.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
        let location: URL
        do {
            location = try await store.trash(id)
        } catch {
            log.error("could not move \(id.relativePath, privacy: .public) to the Trash: \(String(describing: error), privacy: .public)")
            await notify("Margin could not move \"\(title)\" to the Trash. \(error.localizedDescription)")
            return nil
        }
        log.notice("moved \(id.relativePath, privacy: .public) to the Trash")
        if wasOpen {
            openNote = nil
            movedFrom = nil
            let at = order.firstIndex(of: id) ?? order.count
            let next = (Array(order.dropFirst(at + 1)) + Array(order.prefix(at)).reversed()).first
            if let next {
                await open(next)
            } else {
                _ = try? await editor.send(.closeDocument(CloseDocument(id: id)))
            }
        }
        await apply(FolderEvents(paths: [store.root.appendingPathComponent(id.relativePath).path], rescan: false), from: store)
        return Trashed(id: id, title: title, location: location)
    }

    /// Brings a trashed note back into its folder and opens it.
    func restore(_ trashed: Trashed) async {
        guard let store else { return }
        do {
            let restored = try await store.restore(trashed.id, from: trashed.location)
            log.notice("restored \(restored.relativePath, privacy: .public) from the Trash")
            await apply(FolderEvents(paths: [store.root.appendingPathComponent(restored.relativePath).path], rescan: false), from: store)
            await open(restored)
        } catch {
            log.error("could not restore \(trashed.id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            await notify("Margin could not bring back \"\(trashed.title)\". \(error.localizedDescription)")
        }
    }

    /// A rename, with how many links in how many notes still name the old title.
    struct Renamed: Equatable, Sendable {
        let from: NoteID
        let to: NoteID
        let links: Int
        let notes: Int
    }

    /// Renames `id` to the name `title` makes, numbered when taken, and follows it when it is the
    /// open note. Links to it stay as they are; the result counts them so the user can be asked
    /// first. Nil when the title makes the name the note already has, or the rename fails.
    func rename(_ id: NoteID, to title: String) async -> Renamed? {
        guard let store else { return nil }
        if openNote == id { await flush() }
        let before = notes
        let renamed: NoteID
        do {
            renamed = try await store.rename(id, to: title)
        } catch {
            log.error("could not rename \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            await notify("Margin could not rename \"\(Self.title(of: id))\". \(error.localizedDescription)")
            return nil
        }
        guard renamed != id else { return nil }
        if let kept = unsealed.removeValue(forKey: id) { unsealed[renamed] = kept }
        if definitionsNote == id.relativePath { settings.calcDefinitions = renamed.relativePath }
        history.moved(id, to: renamed)
        log.notice("renamed \(id.relativePath, privacy: .public) to \(renamed.relativePath, privacy: .public)")
        let wasOpen = openNote == id
        if wasOpen {
            openNote = renamed
            movedFrom = id
        }
        // A tab can hold a note that is not open (M24.17), so the page hears of every rename.
        _ = try? await editor.send(.noteMoved(NoteMoved(from: id, to: renamed)))
        if wasOpen { onOpened?(renamed) }
        await apply(FolderEvents(paths: [id, renamed].map { store.root.appendingPathComponent($0.relativePath).path }, rescan: false), from: store)
        let updates = await store.linkUpdates(from: id, to: renamed, before: before, after: notes, among: await mayLink(to: id))
        return Renamed(from: id, to: renamed, links: updates.reduce(0) { $0 + $1.count }, notes: updates.count)
    }

    /// What the user is asked before a heading is renamed: the heading, and how many links in how
    /// many notes point to it, the open note's own among them.
    struct HeadingQuestion: Equatable, Sendable {
        let heading: String
        let links: Int
        let notes: Int
    }

    /// The new heading, and whether the links to the old one follow it.
    struct HeadingAnswer: Equatable, Sendable {
        let name: String
        let updateLinks: Bool
    }

    /// Renames a heading of the open note (M16.8). It counts the links to it, asks, then rewrites
    /// the links in other notes on disk and answers the open note's edits for the page to make.
    func renameHeading(_ request: RenameHeading, ask: (HeadingQuestion) async -> HeadingAnswer?) async -> HeadingRenamed {
        let none = HeadingRenamed(edits: [])
        guard let store, request.id == openNote, request.epoch == epoch else { return none }
        let units = Array(request.text.utf16)
        guard request.from >= 0, request.from < request.to, request.to <= units.count else { return none }
        let old = String(decoding: units[request.from..<request.to], as: UTF16.self)
        let id = request.id
        let listed = notes
        // The open note's own links, which the page changes itself.
        let own = { (new: String) in HeadingRewrite.edits(in: request.text, of: id, target: id, from: old, to: new, among: listed) }
        let counted = own(old)
        let others = await store.headingLinkUpdates(target: id, from: old, to: old, among: listed, except: id)
        let question = HeadingQuestion(heading: old, links: counted.count + others.reduce(0) { $0 + $1.count }, notes: (counted.isEmpty ? 0 : 1) + others.count)
        guard let answer = await ask(question) else { return none }
        let name = answer.name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, name != old, !name.contains(where: \.isNewline) else { return none }
        var edits = [HeadingRewrite.Edit(from: request.from, to: request.to, insert: name)]
        if answer.updateLinks, name.contains(where: { "|[]".contains($0) }) {
            // A wikilink cannot hold | or brackets, so the links would stop naming the heading (M16.F2).
            _ = try? await editor.send(.notice(Notice(text: "Renamed the heading only, since a link cannot hold | or brackets.")))
        } else if answer.updateLinks {
            edits += own(name)
            let updates = await store.headingLinkUpdates(target: id, from: old, to: name, among: listed, except: id)
            await reached(.headingLinksRead)
            var written: [String] = []
            var skipped = 0
            for update in updates {
                do {
                    if try await store.apply(update) { written.append(store.root.appendingPathComponent(update.note.relativePath).path) } else { skipped += 1 }
                } catch {
                    skipped += 1
                    log.error("could not update heading links in \(update.note.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
                }
            }
            await apply(FolderEvents(paths: written, rescan: false), from: store)
            if skipped > 0 {
                let text = skipped == 1 ? "1 note changed on disk meanwhile and still links to \"\(old)\"." : "\(skipped) notes changed on disk meanwhile and still link to \"\(old)\"."
                _ = try? await editor.send(.notice(Notice(text: text)))
            }
        }
        return HeadingRenamed(edits: edits.sorted { $0.from < $1.from })
    }

    /// What the user is asked before a section moves to a note of its own (M24.18): the section's
    /// heading, the new note's file name, and each note whose links point into the section, by
    /// title with how many, most first.
    struct SectionMoveQuestion: Equatable, Sendable {
        let heading: String
        let note: String
        let notes: [LinkCount]
        var links: Int { notes.reduce(0) { $0 + $1.count } }
    }

    struct LinkCount: Equatable, Sendable {
        let title: String
        let count: Int
    }

    /// Whether the links into the section follow it. Nil is Cancel.
    enum SectionMoveAnswer: Equatable, Sendable { case moveAndUpdate, moveOnly }

    /// Moves a section of the open note to a note of its own (M24.18). It counts the links into the
    /// section, asks, writes the new note in the open note's folder, points the links at it when
    /// asked to, and answers the open note's edits for the page to make.
    func moveSection(_ request: MoveSection, ask: (SectionMoveQuestion) async -> SectionMoveAnswer?) async -> HeadingRenamed {
        let none = HeadingRenamed(edits: [])
        guard let store, request.id == openNote, request.epoch == epoch, let heading = request.headings.first else { return none }
        let units = Array(request.text.utf16)
        guard request.from >= 0, request.from < request.to, request.to <= units.count else { return none }
        let origin = request.id
        let folder = (origin.relativePath as NSString).deletingLastPathComponent
        guard let file = try? await store.freeNoteName(for: heading, in: folder) else { return none }
        // The note list as it will be, so a link names the new note by its shortest name.
        let listed = { (new: NoteID) in self.notes + [NoteMeta(id: new, title: (file as NSString).deletingPathExtension, folder: folder, modified: self.now(), size: 0)] }
        let outside = { (edit: HeadingRewrite.Edit) in edit.to <= request.from || edit.from >= request.to }
        let own = { (new: NoteID) in SectionMove.retarget(in: request.text, of: origin, origin: origin, moved: request.headings, to: new, among: listed(new)).filter(outside) }
        let planned = NoteID(relativePath: folder.isEmpty ? file : folder + "/" + file)
        let counted = own(planned)
        let others = await store.sectionLinkUpdates(origin: origin, moved: request.headings, to: planned, among: listed(planned), except: origin)
        let title = { (id: NoteID) in self.notes.first { $0.id == id }?.title ?? ((id.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension }
        let counts = Self.mostFirst(others.map { LinkCount(title: title($0.note), count: $0.count) } + (counted.isEmpty ? [] : [LinkCount(title: title(origin), count: counted.count)]))
        guard let answer = await ask(SectionMoveQuestion(heading: heading, note: file, notes: counts)) else { return none }
        // The moved text's links to headings that stayed name the open note.
        let body = SectionMove.outward(request.body, origin: origin, moved: request.headings, among: listed(planned))
        let new: NoteID
        do {
            new = try await makeNote(title: heading, in: folder, text: body, store: store)
        } catch {
            log.error("could not write the moved section: \(String(describing: error), privacy: .public)")
            _ = try? await editor.send(.notice(Notice(text: "Margin could not write the new note, so the section stayed where it was.")))
            return none
        }
        var written = [store.root.appendingPathComponent(new.relativePath).path]
        var edits: [HeadingRewrite.Edit] = []
        if answer == .moveAndUpdate {
            edits += own(new)
            var skipped = 0
            let updates = await store.sectionLinkUpdates(origin: origin, moved: request.headings, to: new, among: listed(new), except: origin)
            await reached(.sectionLinksRead)
            for update in updates {
                do {
                    if try await store.apply(update) { written.append(store.root.appendingPathComponent(update.note.relativePath).path) } else { skipped += 1 }
                } catch {
                    skipped += 1
                    log.error("could not update section links in \(update.note.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
                }
            }
            if skipped > 0 {
                let text = skipped == 1 ? "1 note changed on disk meanwhile and still links to the section's old place." : "\(skipped) notes changed on disk meanwhile and still link to the section's old place."
                _ = try? await editor.send(.notice(Notice(text: text)))
            }
        }
        await apply(FolderEvents(paths: written, rescan: false), from: store)
        // The section's place holds a link to the new note, with the line breaks that ended the section and none of its trailing spaces, which would break the line.
        let section = String(decoding: units[request.from..<request.to], as: UTF16.self)
        let tail = String(section.reversed().prefix { $0.isWhitespace }.reversed().drop { $0 != "\n" })
        let link = LinkRoute.wikilinkText(for: new, among: listed(new))
        edits.append(HeadingRewrite.Edit(from: request.from, to: request.to, insert: link + tail))
        return HeadingRenamed(edits: edits.sorted { $0.from < $1.from })
    }

    /// What the user is asked before the open note merges into another (M24.181): both notes'
    /// titles, and each note whose links point at the open note, by title with how many, most first.
    struct MergeQuestion: Equatable, Sendable {
        let source: String
        let target: String
        let notes: [LinkCount]
        var links: Int { notes.reduce(0) { $0 + $1.count } }
    }

    /// Merges the open note into `request.into` (M24.181). It saves the open note, counts the links
    /// to it, asks, then writes its text at the end of the target after a snapshot, and only when the
    /// target is unchanged since Margin read it. The open note goes to the Trash, the target opens,
    /// and every link to the open note points at the target.
    func mergeNote(_ request: MergeNote, ask: (MergeQuestion) async -> Bool) async {
        let source = request.id
        let target = request.into
        guard let store, source == openNote, request.epoch == epoch, target != source, notes.contains(where: { $0.id == target }) else { return }
        let title = { (id: NoteID) in self.notes.first { $0.id == id }?.title ?? ((id.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension }
        let say = { (text: String) async in _ = try? await self.editor.send(.notice(Notice(text: text))) }
        if await flush()?.outcome == .failed {
            await say("Margin could not save \(title(source)), so nothing was merged.")
            return
        }
        let read = await store.renameSources([source, target])
        guard let from = read.first(where: { $0.note == source }) else {
            await say("\(title(source)) opens read-only or could not be read, so nothing was merged.")
            return
        }
        guard let into = read.first(where: { $0.note == target }) else {
            await say("\(title(target)) opens read-only or could not be read, so nothing was merged.")
            return
        }
        let before = notes
        let after = notes.filter { $0.id != source }
        let own = LinkRewrite.rewrite(into.text, in: target, from: source, to: target, before: before, after: after)
        let others = await store.linkUpdates(from: source, to: target, before: before, after: after).filter { $0.note != target }
        let counts = Self.mostFirst(others.map { LinkCount(title: title($0.note), count: $0.count) } + (own.count == 0 ? [] : [LinkCount(title: title(target), count: own.count)]))
        guard await ask(MergeQuestion(source: title(source), target: title(target), notes: counts)) else { return }
        // The merged text's links to itself by name point at the target, and its relative paths start from the target's folder.
        let moved = LinkRewrite.rewrite(from.text, in: source, from: source, to: target, before: before, after: after).text
        let folder = { (id: NoteID) in (id.relativePath as NSString).deletingLastPathComponent }
        let merged = NoteMerge.joined(own.text, NoteMerge.rebase(moved, from: folder(source), to: folder(target)))
        do {
            guard try await store.apply(NoteStore.LinkUpdate(note: target, text: merged, count: own.count, shape: into.shape, digest: into.digest)) else {
                await say("\(title(target)) changed on disk meanwhile, so nothing was merged.")
                return
            }
        } catch {
            log.error("could not write the merge into \(target.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            await say("Margin could not write \(title(target)), so nothing was merged.")
            return
        }
        let sourceTitle = title(source)
        do {
            _ = try await store.trash(source)
        } catch {
            log.error("could not move the merged \(source.relativePath, privacy: .public) to the Trash: \(String(describing: error), privacy: .public)")
            await say("Margin merged \(sourceTitle) into \(title(target)) but could not move \(sourceTitle) to the Trash.")
        }
        log.notice("merged \(source.relativePath, privacy: .public) into \(target.relativePath, privacy: .public)")
        history.moved(source, to: target)
        if definitionsNote == source.relativePath { settings.calcDefinitions = target.relativePath }
        // The store refuses a save of the trashed note, so opening the target cannot bring it back.
        await open(target)
        // Tabs and the reference pane that held the merged note hold the target.
        _ = try? await editor.send(.noteMoved(NoteMoved(from: source, to: target)))
        var written = [source, target].map { store.root.appendingPathComponent($0.relativePath).path }
        var skipped = 0
        for update in others {
            do {
                if try await store.apply(update) { written.append(store.root.appendingPathComponent(update.note.relativePath).path) } else { skipped += 1 }
            } catch {
                skipped += 1
                log.error("could not update links in \(update.note.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            }
        }
        if skipped > 0 {
            await say(skipped == 1 ? "1 note changed on disk meanwhile and still links to \(sourceTitle)." : "\(skipped) notes changed on disk meanwhile and still link to \(sourceTitle).")
        }
        await apply(FolderEvents(paths: written, rescan: false), from: store)
    }

    /// Link counts with the most first, and notes with as many by title.
    static func mostFirst(_ counts: [LinkCount]) -> [LinkCount] {
        counts.sorted { $0.count != $1.count ? $0.count > $1.count : $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    /// What the user is asked before a table's or a column's new name goes to other notes: how
    /// many references in how many other notes hold the old one.
    struct SchemaRenameQuestion: Equatable, Sendable {
        let kind: SchemaNameKind
        let from: String
        let to: String
        let references: Int
        let notes: Int
        /// Other notes whose schema already has the new name, which the rename leaves as they are (M22-P2.7).
        var clashes = 0
    }

    /// The sheet's three answers. Cancel leaves every note as it is, the open one too.
    enum SchemaRenameAnswer: Equatable, Sendable { case update, keep, cancel }

    /// Renames a table or a column in the open note's sql blocks and in the other notes' (M22.5).
    /// The index names the other notes that hold the old name, the page plans each note's edits,
    /// and the user sees the count before another note changes. The answer is the open note's
    /// edits, for the page to make.
    func renameSchemaName(_ request: RenameSchemaName, ask: (SchemaRenameQuestion) async -> SchemaRenameAnswer) async -> SchemaNameRenamed {
        let none = SchemaNameRenamed(edits: [])
        guard let store, request.id == openNote, request.epoch == epoch else { return none }
        let to = request.to.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !to.isEmpty, to != request.from, !to.contains(where: \.isNewline) else { return none }
        // A note that uses a name holds the name's last word, whatever schema or quotes SQL writes around it.
        let word = { (name: String) in FoldedText.words(in: FoldedText.fold(name)).last }
        let words = Set([request.table, request.from].compactMap(word))
        let others = await store.renameSources(await index.notes(holding: words.sorted(), among: notes.map(\.id)).filter { $0 != request.id })
        let asked = PlanSchemaRename(kind: request.kind, table: request.table, from: request.from, to: to, notes: [RenameNote(id: request.id, text: request.text)] + others.map { RenameNote(id: $0.note, text: $0.text) })
        guard let answer = try? await editor.send(.planSchemaRename(asked)), let plan = try? decodeReply(SchemaRenamePlan.self, from: answer) else { return none }
        // Native has both names, so a note's edits must be this rename and nothing else before a file
        // is written: in order and inside the text, each over one line's text that holds the old
        // name's last word, and each putting in the same one-line text, which holds the new name's.
        let (oldWord, newWord) = (word(request.from), word(to))
        func renames(_ changes: [HeadingRewrite.Edit], in text: String, to insert: String) -> Bool {
            guard !changes.isEmpty, HeadingRewrite.fit(changes, in: text) else { return false }
            let units = Array(text.utf16)
            return changes.allSatisfy { change in
                let replaced = String(decoding: units[change.from..<change.to], as: UTF16.self)
                return change.insert == insert && !replaced.contains(where: \.isNewline) && (oldWord.map { FoldedText.fold(replaced).contains($0) } ?? true)
            }
        }
        guard let own = plan.edits.first(where: { $0.id == request.id })?.changes, let insert = own.first?.insert, !insert.isEmpty, !insert.contains(where: \.isNewline),
              newWord.map({ FoldedText.fold(insert).contains($0) }) ?? true, renames(own, in: request.text, to: insert) else { return none }
        // A note that already has the new name would hold two of it, so it stays as it is (M22-P2.7).
        let clashes = others.filter { source in plan.edits.contains { $0.id == source.note && $0.clash == true } }.count
        let updates = others.compactMap { source -> NoteStore.LinkUpdate? in
            guard let edits = plan.edits.first(where: { $0.id == source.note }), edits.clash != true, renames(edits.changes, in: source.text, to: insert) else { return nil }
            let changes = edits.changes
            return NoteStore.LinkUpdate(note: source.note, text: HeadingRewrite.applying(changes, to: source.text), count: changes.count, shape: source.shape, digest: source.digest)
        }
        let question = SchemaRenameQuestion(kind: request.kind, from: request.from, to: to, references: updates.reduce(0) { $0 + $1.count }, notes: updates.count, clashes: clashes)
        if updates.isEmpty, clashes > 0 {
            let notes = clashes == 1 ? "1 other note already has" : "\(clashes) other notes already have"
            await notify("\(notes) a \(request.kind.rawValue) named \"\(RenameSchemaName.shown(to))\", so Margin left \(clashes == 1 ? "it" : "them") as \(clashes == 1 ? "it was" : "they were").")
        }
        let choice = updates.isEmpty ? SchemaRenameAnswer.keep : await ask(question)
        if choice == .cancel { return none }
        if choice == .update {
            var written: [String] = []
            var skipped = 0
            for update in updates {
                do {
                    if try await store.apply(update) { written.append(store.root.appendingPathComponent(update.note.relativePath).path) } else { skipped += 1 }
                } catch {
                    skipped += 1
                    log.error("could not rename in \(update.note.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
                }
            }
            await apply(FolderEvents(paths: written, rescan: false), from: store)
            if skipped > 0 {
                let name = RenameSchemaName.shown(request.from)
                let text = skipped == 1 ? "1 note changed on disk meanwhile and still names \"\(name)\"." : "\(skipped) notes changed on disk meanwhile and still name \"\(name)\"."
                _ = try? await editor.send(.notice(Notice(text: text)))
            }
        }
        return SchemaNameRenamed(edits: own)
    }

    /// Points every link to a renamed note's old name at its new one, once the user agreed. The
    /// open note is saved first and shows the change in place, through the outside-edit reload.
    func updateLinks(_ renamed: Renamed) async {
        guard let store else { return }
        await flush()
        let after = notes
        let oldTitle = ((renamed.from.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
        let before = after.map { meta in
            meta.id == renamed.to ? NoteMeta(id: renamed.from, title: oldTitle, folder: meta.folder, modified: meta.modified, size: meta.size, created: meta.created) : meta
        }
        var written: [String] = []
        var skipped = 0
        let updates = await store.linkUpdates(from: renamed.from, to: renamed.to, before: before, after: after, among: await mayLink(to: renamed.from))
        await reached(.linksRead)
        for update in updates {
            do {
                if try await store.apply(update) { written.append(store.root.appendingPathComponent(update.note.relativePath).path) } else { skipped += 1 }
            } catch {
                skipped += 1
                log.error("could not update links in \(update.note.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            }
        }
        await apply(FolderEvents(paths: written, rescan: false), from: store)
        // The question counted these links, so a note left as it was is told of (M3-P2-4).
        if skipped > 0 {
            await notify(skipped == 1 ? "1 note changed on disk meanwhile and still links to \"\(oldTitle)\"." : "\(skipped) notes changed on disk meanwhile and still link to \"\(oldTitle)\".")
        }
    }

    /// Writes a save the editor posted, only for the open note and the opening it came from, so a
    /// page that names another file, or a late save from an earlier opening, cannot write. A save
    /// under the name the open note had before a followed rename goes to the new name.
    /// The result is the page's answer, so it marks text saved only when it is on disk.
    @discardableResult
    func save(_ save: Save) async -> SaveResult {
        guard let store else { return SaveResult(outcome: .failed, reason: "Margin has no notes folder yet.") }
        // A save for a note being sealed or decrypted waits for the new file, since the page counts
        // a stale save as saved and would drop its text (M42.F2).
        while sealingNow.contains(save.id) { try? await Task.sleep(for: .milliseconds(10)) }
        guard let id = openNote, save.id == id || save.id == movedFrom, save.epoch == epoch else {
            log.error("dropped a save for \(save.id.relativePath, privacy: .public) from epoch \(save.epoch), which is not the open note's epoch \(self.epoch)")
            return SaveResult(outcome: .stale)
        }
        savesInFlight += 1
        defer { savesInFlight -= 1 }
        await reached(.saving)
        do {
            switch try await editorWrite(id, text: save.text, version: save.version, in: store) {
            case .written(_, let copy):
                log.notice("saved \(id.relativePath, privacy: .public) version \(save.version)")
                await refreshPinInodes(of: [id], store: store)
                if let copy { await keptDiskVersion(of: id, as: copy) }
                await record(save.authorship, of: id, in: store)
                return SaveResult(outcome: .written)
            case .unchanged:
                await record(save.authorship, of: id, in: store)
                return SaveResult(outcome: .unchanged)
            case .stale: return SaveResult(outcome: .stale)
            case .readOnly: return SaveResult(outcome: .readOnly, reason: "This note is open read-only, so Margin did not save it.")
            }
        } catch {
            log.error("could not save \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            return SaveResult(outcome: .failed, reason: error.localizedDescription)
        }
    }

    /// The record is a convenience beside the note, so a failure here never fails the save.
    private func record(_ spans: [AuthorshipSpan]?, of id: NoteID, in store: NoteStore) async {
        guard let spans else { return }
        do {
            try await store.setAuthorship(spans, of: id)
        } catch {
            log.error("could not write authorship of \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    /// Saves still on their way to disk, which quit waits for.
    private(set) var savesInFlight = 0

    enum QuitDecision: Equatable, Sendable {
        case quit
        /// Quitting now would lose text, for this reason.
        case ask(String)
    }

    /// Saves the open note, waits for saves still on their way to disk, and says whether quitting
    /// now would lose text.
    func prepareToQuit() async -> QuitDecision {
        let name = openNote.map { (($0.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension } ?? "the note"
        let flushed = await flush()
        await waitForSaves()
        if let flushed, flushed.outcome == .failed {
            return .ask(["Margin could not save \(name).", flushed.reason].compactMap { $0 }.joined(separator: " "))
        }
        if savesInFlight > 0 { return .ask("Margin is still writing \(name) to disk.") }
        return .quit
    }

    private func waitForSaves(timeout: Duration = .seconds(2)) async {
        let deadline = ContinuousClock.now + timeout
        while savesInFlight > 0, ContinuousClock.now < deadline { try? await Task.sleep(for: .milliseconds(10)) }
    }

    /// Asks the editor for unsaved text, writes it, and tells the page what happened. Returns nil
    /// when there was nothing to write. Gives up after `timeout` at each step, so quit and panel
    /// close never hang on a stuck web view.
    @discardableResult
    func flush(timeout: Duration = .seconds(2)) async -> SaveResult? {
        guard openNote != nil else { return nil }
        // A page that never answers may hold unsaved text, so the flush counts as failed.
        guard let answered = await within(timeout, "flush", { try await self.requestFlush() }) else {
            return SaveResult(outcome: .failed, reason: "The editor did not answer, so Margin could not save the last changes.")
        }
        guard let result = answered else { return nil }
        let saved = await save(Save(id: result.id, epoch: result.epoch, version: result.version, text: result.text, authorship: result.authorship))
        let report = SaveReport(epoch: result.epoch, version: result.version, outcome: saved.outcome, reason: saved.reason)
        _ = await within(timeout, "saveReport") { _ = try await self.editor.send(.saveReport(report)) }
        return saved
    }

    @MainActor private final class Once {
        var done = false
    }

    /// Runs `work` and returns nil if it throws or takes longer than `timeout`.
    private func within<T: Sendable>(_ timeout: Duration, _ name: String, _ work: @escaping @MainActor () async throws -> T) async -> T? {
        await withCheckedContinuation { (continuation: CheckedContinuation<T?, Never>) in
            let once = Once()
            let finish = { @MainActor (result: T?) in
                guard !once.done else { return }
                once.done = true
                continuation.resume(returning: result)
            }
            Task { @MainActor in
                do {
                    finish(try await work())
                } catch {
                    log.error("\(name, privacy: .public) failed: \(String(describing: error), privacy: .public)")
                    finish(nil)
                }
            }
            Task { @MainActor in
                try? await Task.sleep(for: timeout)
                if !once.done { log.error("\(name, privacy: .public) timed out after \(timeout)") }
                finish(nil)
            }
        }
    }

    private func requestFlush() async throws -> FlushResult? {
        guard let reply = try await editor.send(.flush), !(reply is NSNull) else { return nil }
        return try decodeReply(FlushResult.self, from: reply)
    }

    /// Makes the folder watcher. Tests replace it.
    var makeWatcher: @Sendable (URL) -> FolderWatcher? = { FolderWatcher(root: $0) }
    /// Called when a folder event names `.margin/plugins/`, so the page and Settings hear of a plugin that changed (M32.F2).
    var onPluginsChanged: (@MainActor () -> Void)?

    /// Starts the folder watcher before the scan, so a change made during the scan still arrives.
    private func watch(_ folder: URL, store: NoteStore) async {
        await stopWatching()
        let make = makeWatcher
        // FSEventStreamCreate opens every parent of the folder, and a stalled iCloud Drive holds that open, so it runs off the main thread.
        guard let watcher = await Task.detached(operation: { make(folder) }).value else {
            log.error("could not watch \(folder.path, privacy: .public)")
            return
        }
        self.watcher = watcher
        watching = Task { [weak self] in
            for await events in watcher.events {
                await self?.apply(events, from: store)
                if events.rescan || events.paths.contains(where: { $0.contains("/.margin/commands/") || $0.hasSuffix("/.margin/ai.json") }) { await self?.sendSavedCommands() }
                // Moving `.margin` itself away takes both with it, and that event names only the folder.
                // So does moving the templates folder, whose own path ends without a slash.
                let marginMoved = events.paths.contains { $0.hasSuffix("/.margin") }
                let templatesTouched = events.paths.contains { $0.contains("/\(NoteTemplates.folder)/") || $0.hasSuffix("/\(NoteTemplates.folder)") }
                if events.rescan || marginMoved || templatesTouched { await self?.sendTemplates() }
                if events.rescan || marginMoved || events.paths.contains(where: { $0.hasSuffix("/\(NoteSnippets.file)") }) { await self?.sendSnippets() }
                if events.rescan || marginMoved || events.paths.contains(where: { $0.hasSuffix("/\(NoteSchemaFile.file)") }) { await self?.sendSchemaConfig() }
                if events.rescan || marginMoved || NoteHooks.touched(events.paths) { await self?.sendHooks() }
                if events.rescan || marginMoved || PluginFolder.touched(events.paths) { self?.onPluginsChanged?() }
                if events.rescan || marginMoved || OwnThemes.touched(events.paths) { await self?.sendOwnTheme() }
                if events.paths.contains(where: { $0.hasSuffix("/.margin/ai.json") }) { self?.startSemanticIndex() }
            }
        }
    }

    /// Follows the open note to its new path when its file turns up there, by inode, and marks it
    /// deleted when its path is gone and no rename explains it. A rename that arrives in two
    /// deliveries is followed on the second. If the user opened another note meanwhile, it stops.
    private func openNoteLeft(_ open: NoteID, gone: Bool, candidates: [NoteID]) async {
        guard let store, gone || openNoteDeleted else { return }
        let opening = epoch
        let found = await store.follow(open, among: candidates)
        await reached(.lookedForRename)
        guard openNote == open, epoch == opening else { return }
        if let moved = found {
            openNote = moved
            movedFrom = open
            openNoteDeleted = false
            log.notice("followed \(open.relativePath, privacy: .public) to \(moved.relativePath, privacy: .public)")
            _ = try? await editor.send(.noteMoved(NoteMoved(from: open, to: moved)))
            onOpened?(moved)
        } else if gone, !openNoteDeleted {
            openNoteDeleted = true
            _ = try? await editor.send(.markDeleted(MarkDeleted(id: open)))
        }
    }

    private func keptDiskVersion(of id: NoteID, as copy: NoteID) async {
        let name = (copy.relativePath as NSString).lastPathComponent
        log.notice("kept the disk version of \(id.relativePath, privacy: .public) as \(name, privacy: .public)")
        _ = try? await editor.send(.notice(Notice(text: "Kept the disk version as \(name)")))
    }

    /// The open note's path has a file again. A note that was deleted and came back with the
    /// bytes Margin already holds has nothing to apply, so the page only drops its banner.
    private func openNoteBack() async {
        let restored = openNoteDeleted
        openNoteDeleted = false
        await reloadOpenNote(restored: restored)
    }

    /// Shows an outside change to the open note in place. When the page holds unsaved text, the
    /// disk version goes to a conflict copy first, then the page's text is saved to the note.
    /// The store takes the outside edit as the note's base only once the page or a copy holds it.
    /// If the user opened another note meanwhile, it stops; a save from the old note checks the
    /// disk itself.
    private func reloadOpenNote(restored: Bool = false) async {
        guard let store, let id = openNote else { return }
        let opening = epoch
        do {
            let read = try await store.readOutsideEdit(id)
            await reached(.readOutsideEdit)
            guard openNote == id, epoch == opening else { return }
            guard let external = read else {
                if restored { _ = try? await editor.send(.markRestored(MarkRestored(id: id))) }
                return
            }
            var text = external.text
            var opened: Unsealed?
            if id.isEncrypted {
                // Not adopted, so the next save keeps the version this key cannot open as a conflict copy.
                guard let keys = try? await unlock(), let plain = try? Age.decrypt(external.data, with: keys) else {
                    await notify("\"\(Self.title(of: id))\" changed on disk, and this Mac's key does not open the new version.")
                    return
                }
                let decoded = TextCodec.decode(plain)
                (text, opened) = (decoded.text, Unsealed(text: decoded.text, shape: decoded.shape))
                guard openNote == id, epoch == opening else { return }
            }
            let reply = try await editor.send(.applyExternalText(ApplyExternalText(id: id, text: text)))
            guard openNote == id, epoch == opening else { return }
            let result = try decodeReply(ApplyResult.self, from: reply ?? NSNull())
            if result.applied {
                await store.adopt(external, for: id)
                if let opened { unsealed[id] = opened }
            } else if result.reason == .unsaved {
                let copy = try await store.keep(external, of: id, at: now())
                await flush()
                await keptDiskVersion(of: id, as: copy)
            } else {
                log.notice("the page did not take the outside edit to \(id.relativePath, privacy: .public): \(result.reason?.rawValue ?? "no reason", privacy: .public)")
            }
        } catch {
            log.error("could not show the outside edit to \(id.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }

    /// Stops the watcher and waits for a delivery it is applying, so nothing lands afterwards.
    func stopWatching() async {
        watcher?.stop()
        watching?.cancel()
        await watching?.value
        watcher = nil
        watching = nil
    }

    /// Applies one delivery to the current folder. Tests call it to deliver a rescan, which
    /// FSEvents sends only after it drops events.
    func apply(_ events: FolderEvents) async {
        guard let store else { return }
        await apply(events, from: store)
    }

    /// Brings the notes and the index in line with what changed on disk, then refreshes the list.
    /// Dropped events mean a full rescan, which also drops notes that are gone.
    /// The open note opens before the index holds the folder, and other notes change outside the
    /// editor, so the page draws its bases again whenever the index changes (M28.F2).
    private func notesChanged() async {
        _ = try? await editor.send(.notesChanged)
        await sendBacklinks()
        await updateSpotlight()
    }

    /// The notes opened this session, for ⌘[ and ⌘] (M16.5).
    private(set) var history = History()

    /// Set while ⌘[ or ⌘] opens a note, so the opening does not count as a new step.
    private var navigating = false

    /// ⌘[: the note opened before this one.
    func goBack() async {
        let before = history
        guard let target = history.goBack(from: openNote) else { return }
        await navigate(to: target, restoring: before)
    }

    /// ⌘]: the note left by ⌘[.
    func goForward() async {
        let before = history
        guard let target = history.goForward(from: openNote) else { return }
        await navigate(to: target, restoring: before)
    }

    /// Opens a note from the stacks. One that does not open, as when the open note's text cannot be
    /// saved, leaves the stacks as they were, without the note when its file is gone (M16.F1).
    private func navigate(to target: NoteID, restoring before: History) async {
        navigating = true
        await open(target)
        navigating = false
        guard openNote != target else { return }
        history = before
        if let store, !FileManager.default.fileExists(atPath: store.root.appendingPathComponent(target.relativePath).path) { history.forget([target]) }
    }

    /// Note Health (M16.3): the open note's links that lead nowhere, from its text as saved. Text
    /// that cannot be saved stops the check, since the file would hold older lines (M16.F3).
    func noteHealth() async throws -> NoteHealthReport {
        guard let store, let id = openNote else { throw NoteHealthError.nothingOpen }
        if await flush()?.outcome == .failed { throw NoteHealthError.unsaved }
        let text = try await store.read(id).text
        let links = await index.resolvedLinks(in: text, of: id)
        var headings: [NoteID: [String]] = [:]
        for case .heading(let target, _) in links.map(\.target) where headings[target] == nil {
            headings[target] = await index.headings(of: target)
        }
        let root = store.root
        let exists = { (path: String) in FileManager.default.fileExists(atPath: root.appendingPathComponent(path).path) }
        var held: [String: HealthBackup] = [:]
        if let backups {
            for case .file(let path) in links.map(\.target) where !exists(path) && held[path] == nil {
                if let found = try? await backups.newest(holding: path) { held[path] = HealthBackup(name: found.name, at: found.at.ISO8601Format(), path: path) }
            }
        }
        let issues = NoteHealth.issues(in: links, fileExists: exists, headings: { headings[$0] }, backup: { held[$0] })
        return NoteHealthReport(id: id, issues: issues)
    }

    enum NoteHealthError: LocalizedError {
        case nothingOpen, unsaved
        var errorDescription: String? {
            switch self {
            case .nothingOpen: "Open a note to check its links."
            case .unsaved: "Margin could not save this note, so its links were not checked."
            }
        }
    }

    /// The open note and the backlinks the page last heard for it (M16.2).
    private var backlinksSent: (note: NoteID, links: [NoteID], mentions: [MentionNote])?

    /// The notes that link to the open note, sent after it opens when it has any, since the page
    /// clears its list on every open, and again whenever they change.
    func sendBacklinks() async {
        guard let id = openNote else { return }
        let links = await index.backlinks(to: id)
        let mentions = await unlinkedMentions(of: id)
        if let sent = backlinksSent, sent.note == id, sent.links == links, sent.mentions == mentions { return }
        let opened = backlinksSent?.note != id
        backlinksSent = (id, links, mentions)
        if opened, links.isEmpty, mentions.isEmpty { return }
        let notes = links.map { link in
            let meta = self.notes.first { $0.id == link }
            let title = meta?.title ?? ((link.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
            return BacklinkNote(id: link, title: title, folder: meta?.folder ?? (link.relativePath as NSString).deletingLastPathComponent)
        }
        _ = try? await editor.send(.backlinks(Backlinks(id: id, notes: notes, mentions: mentions)))
    }

    /// Export Section… (M24.321): the section the page read, drawn by the page as a note of its
    /// own for HTML, PDF and plain text, with its heading as the document's title, or its Markdown bundle.
    func exportSection(_ request: ExportSection, as format: ExportFormat, to url: URL) async throws {
        guard let store else { throw ExportError.nothingOpen }
        if format == .markdown {
            return try Exporter.writeMarkdownBundle(request.bundle, from: store.root, to: url, trash: trashItem)
        }
        if format == .taggedPDF {
            let marks = await pageMarks(for: request.id, title: request.bundle.title, section: true)
            return try await taggedPDF(id: request.id, text: request.text, title: request.bundle.title, marks: marks).write(to: url, options: .atomic)
        }
        let reply = try await editor.send(.renderNote(RenderNote(id: request.id, text: request.text)))
        let rendered = try decodeReply(RenderedHTML.self, from: reply ?? NSNull())
        var html = HTMLDocument.inlineImages(HTMLDocument.retitled(rendered.html, request.bundle.title), root: store.root)
        if !settings.remoteImages { html = HTMLDocument.blockingRemoteImages(html) }
        if format == .plainText { return try Exporter.writeText(rendered.text, to: url) }
        let marks = await pageMarks(for: request.id, title: request.bundle.title, section: true)
        html = HTMLDocument.templated(html, css: marks.css)
        if format == .pdf {
            try await Exporter.writePDF(html, to: url, marks: marks)
        } else {
            try Exporter.writeHTML(html, to: url)
        }
    }

    /// Export Notes Folder… (M24.28): the open note is saved first, then every note Margin lists
    /// and every file inside the folder a note links to or shows go to `destination`, off the main actor.
    func exportFolder(to destination: URL, format: FolderExport.Format = .markdown, only: Set<NoteID>? = nil) async throws -> FolderExport.Outcome {
        guard let store, let folder else { return FolderExport.Outcome(notes: 0, files: 0, leftOut: 0) }
        await flush()
        var assets = Set<String>()
        var pages: [(path: String, title: String, html: String)] = []
        // Export Listed Notes… (M24.32) passes the notes the list shows, and a link to any other leads nowhere.
        let listed = only.map { only in notes.filter { only.contains($0.id) } } ?? notes
        // A folder export keeps an encrypted note sealed: the HTML leaves it out and says so, and the
        // Markdown copy carries its age file as it is (D61, M42.F4).
        let sealed = listed.filter { $0.id.isEncrypted && !$0.isPlaceholder }.count
        for meta in listed.sorted(by: { $0.id.relativePath < $1.id.relativePath }) where !meta.isPlaceholder && !meta.id.isEncrypted {
            guard let note = try? await store.peek(meta.id) else { continue }
            for (_, target) in await index.resolvedLinks(in: note.text, of: meta.id) {
                if case .file(let path) = target { assets.insert(path) }
            }
            // A base is a view of other notes, not a page of its own.
            guard format == .html, (meta.id.relativePath as NSString).pathExtension.lowercased() != "base" else { continue }
            let reply = try await editor.send(.renderNote(RenderNote(id: meta.id, text: note.text)))
            let rendered = try decodeReply(RenderedHTML.self, from: reply ?? NSNull())
            let path = FolderExport.page(of: meta.id.relativePath)
            var html = FolderExport.pageLinks(rendered.html, at: path) { LinkRoute.wikilink($0, among: listed)?.relativePath }
            if !settings.remoteImages { html = HTMLDocument.blockingRemoteImages(html) }
            pages.append((path, meta.title, html))
        }
        let paths = listed.map(\.id.relativePath).sorted()
        let named = assets.sorted()
        let trash = trashItem
        if format == .html {
            let built = pages
            let held = listed.filter(\.isPlaceholder).count
            let title = folder.lastPathComponent
            var outcome = try await Task.detached { try FolderExport.writeSite(pages: built, assets: named, leftOut: held, title: title, from: folder, to: destination, trash: trash) }.value
            outcome.sealed = sealed
            return outcome
        }
        return try await Task.detached { try FolderExport.write(notes: paths, assets: named, from: folder, to: destination, trash: trash) }.value
    }

    /// The time zone a restored note's name gives its backup's time in. Tests fix it.
    var backupTimeZone = TimeZone.current

    /// The notes folder's backups, newest first, each with its count of files (M24.271).
    func listBackups() async -> BackupList {
        guard let backups, let found = try? await backups.list() else { return BackupList(backups: []) }
        var items: [BackupItem] = []
        for backup in found {
            let files = (try? await backups.manifest(of: backup.name))?.files ?? 0
            items.append(BackupItem(name: backup.name, at: backup.at.ISO8601Format(), files: files))
        }
        return BackupList(backups: items)
    }

    /// The notes a backup holds, each with what it is in the notes folder now.
    func listBackupNotes(_ name: String) async -> BackupNotes {
        guard let backups else { return BackupNotes(problem: BackupStore.BackupError.noSuchBackup.localizedDescription) }
        do {
            return BackupNotes(notes: try await backups.notes(in: name, extensions: settings.extensions).map { BackupNote(path: $0.path, state: $0.state) })
        } catch {
            return BackupNotes(problem: error.localizedDescription)
        }
    }

    /// Puts one note back from a backup without overwriting anything, and says what it did. The
    /// note it wrote joins the list at once.
    func restoreFromBackup(_ request: RestoreFromBackup) async -> BackupRestored {
        guard let backups, let store, let made = BackupStore.time(of: request.name) else { return BackupRestored(said: BackupStore.BackupError.noSuchBackup.localizedDescription, failed: true) }
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = backupTimeZone
        let c = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: made)
        let label = String(format: "%04d-%02d-%02d %02d.%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0, c.hour ?? 0, c.minute ?? 0)
        do {
            guard let written = try await backups.restore(request.path, from: request.name, label: label) else {
                return BackupRestored(said: "\(request.path) is the same as in that backup.", failed: false)
            }
            await apply(FolderEvents(paths: [store.root.appendingPathComponent(written).path], rescan: false), from: store)
            return BackupRestored(said: written == request.path ? "Restored \(written)." : "Put \(written) beside \(request.path), which changed since.", failed: false)
        } catch {
            return BackupRestored(said: error.localizedDescription, failed: true)
        }
    }

    /// Shows a backup's folder in Finder, by a name `listBackups` gives.
    func showBackup(_ name: String) async {
        guard let backups, (try? await backups.list())?.contains(where: { $0.name == name }) == true else { return }
        openInFinder(backups.root.appendingPathComponent(name, isDirectory: true))
    }

    /// Backs the notes folder up at once, changed or not, and says how it went (M24.27).
    func backUpNow() async {
        guard let backups else { return }
        await backUp(backups, force: true)
    }

    /// Backs the notes folder up five minutes after it opens and then each hour. The loop holds
    /// the model only between waits, so a model that goes away ends it.
    private func startBackups(_ store: BackupStore) {
        backupLoop?.cancel()
        backups = store
        guard schedulesBackups else { return }
        let sleep = backupSleep
        backupLoop = Task { [weak self] in
            var wait = Duration.seconds(300)
            while !Task.isCancelled {
                do { try await sleep(wait) } catch { return }
                guard let self, self.backups === store else { return }
                await self.backUp(store, force: false)
                wait = .seconds(3_600)
            }
        }
    }

    /// One backup and the tiers after it. A backup on the hour says nothing when it works, and
    /// Back Up Now always says how it went.
    private func backUp(_ store: BackupStore, force: Bool) async {
        let say = { (text: String) async in _ = try? await self.editor.send(.notice(Notice(text: text))) }
        do {
            let outcome = try await store.backUp(force: force)
            try await store.prune()
            guard force else { return }
            switch outcome {
            case .made(_, let files, let leftOut):
                let copied = files == 1 ? "Backed up 1 file." : "Backed up \(files) files."
                let left = leftOut == 0 ? "" : leftOut == 1 ? " Left out 1 file iCloud has not put on this Mac." : " Left out \(leftOut) files iCloud has not put on this Mac."
                await say(copied + left)
            case .unchanged, .empty:
                await say("The notes folder holds no file to back up.")
            }
        } catch {
            log.error("could not back up: \(String(describing: error), privacy: .public)")
            await say("Margin could not back up the notes folder. \(error.localizedDescription)")
        }
    }

    /// The .editorconfig files that apply to a listed note's folder, nearest first (M24.52).
    func editorConfigs(for id: NoteID) -> EditorConfigs {
        guard let store, notes.contains(where: { $0.id == id }) else { return EditorConfigs(files: []) }
        let folder = store.root.appendingPathComponent(id.relativePath).deletingLastPathComponent()
        return EditorConfigs(files: EditorConfigLookup.find(from: folder), prettier: PrettierConfigLookup.find(from: folder))
    }

    /// Layouts… (M24.60): the folder's saved layouts by name, each with its count of tabs and its mode.
    func layoutList() -> LayoutList {
        guard let folder else { return LayoutList(layouts: []) }
        return LayoutList(layouts: layouts.layouts(in: folder).map { LayoutEntry(name: $0.name, tabs: $0.tabs.count, mode: $0.mode) })
    }

    /// Save Layout… (M24.60): the page's part with the panel's and the mode, under the request's
    /// name. True when it replaced a layout of that name.
    @discardableResult func saveLayout(_ request: SaveLayout) -> Bool {
        guard let folder else { return false }
        return layouts.save(SavedLayout(name: request.name, tabs: request.tabs, current: request.current, reference: request.reference, mode: mode, panel: panelLayout()), in: folder)
    }

    /// Puts a saved layout's panel and mode back, and answers with its tabs and reference note,
    /// leaving out each note that is gone. A current tab that is gone passes to the tab before it,
    /// or after it when it was first, as closing a tab does.
    func loadLayout(named name: String) async -> PageLayout {
        guard let folder, let layout = layouts.layouts(in: folder).first(where: { $0.name == name }) else {
            return PageLayout(problem: "No layout is saved as \(name).")
        }
        applyPanelLayout(layout.panel)
        await setMode(layout.mode)
        let listed = Set(notes.map(\.id.relativePath))
        let tabs = layout.tabs.filter(listed.contains)
        let before = layout.tabs.prefix(layout.current).filter(listed.contains).count
        let stays = layout.tabs.indices.contains(layout.current) && listed.contains(layout.tabs[layout.current])
        return PageLayout(tabs: tabs, current: stays ? before : max(before - 1, 0), reference: layout.reference.flatMap { listed.contains($0) ? $0 : nil })
    }

    func deleteLayout(named name: String) {
        guard let folder else { return }
        layouts.delete(named: name, in: folder)
    }

    /// The notes folder's agent instruction files, hidden ones among them (M24.57).
    func agentFiles() -> AgentFileList {
        guard let store else { return AgentFileList(files: [], tooBig: []) }
        return AgentFiles.find(root: store.root)
    }

    /// Opens an agent instruction file Margin lists, or shows any other inside the notes folder in Finder.
    func showAgentFile(_ path: String) async {
        guard let store else { return }
        let id = NoteID(relativePath: path)
        if notes.contains(where: { $0.id == id }) { return await open(id) }
        let url = store.root.appendingPathComponent(path).standardizedFileURL
        guard url.path.hasPrefix(store.root.standardizedFileURL.path + "/"), FileManager.default.fileExists(atPath: url.path) else { return }
        reveal(url)
    }

    /// The project's Vale files for a listed note (M24.531).
    func valeFiles(for id: NoteID) -> ValeFiles {
        guard let store, notes.contains(where: { $0.id == id }) else { return ValeFiles(problem: "Margin has no such note.") }
        return ValeLookup.find(note: store.root.appendingPathComponent(id.relativePath))
    }

    /// A file inside the notes folder that a check on a listed note reads (M24.53).
    func projectFile(_ request: ReadProjectFile) -> ProjectFile {
        guard let store, notes.contains(where: { $0.id == request.id }) else { return ProjectFile(problem: "Margin has no such note.") }
        return ProjectFiles.read(request.path, root: store.root, note: request.id)
    }

    /// A listed note's snapshots, newest first, each with its time in ISO 8601 UTC (M24.26).
    func listSnapshots(_ id: NoteID) -> SnapshotList {
        guard notes.contains(where: { $0.id == id }), let found = try? SnapshotStore(root: snapshotsRoot).dated(of: id) else { return SnapshotList(snapshots: []) }
        return SnapshotList(snapshots: found.map { SnapshotItem(name: $0.name, at: $0.at.ISO8601Format()) })
    }

    /// One snapshot's text, read as the editor reads a note, by a name `listSnapshots` gives now,
    /// so a name the page sends can never reach outside the note's own snapshots (M24.26).
    func readSnapshot(_ request: ReadSnapshot) -> NotePeek {
        let store = SnapshotStore(root: snapshotsRoot)
        guard notes.contains(where: { $0.id == request.id }), let found = try? store.dated(of: request.id), found.contains(where: { $0.name == request.name }) else {
            return NotePeek(problem: "Margin has no such snapshot of this note.")
        }
        let url = store.root.appendingPathComponent(request.id.relativePath, isDirectory: true).appendingPathComponent(request.name)
        guard var data = try? Data(contentsOf: url) else { return NotePeek(problem: "Margin could not read that snapshot.") }
        // A snapshot of an encrypted note is its age file (D61), and the open note unlocked the key.
        if request.id.isEncrypted {
            guard let unlockedKeys else { return NotePeek(problem: "The key for encrypted notes is locked. Open the note to unlock it, then look again.") }
            guard let plain = try? Age.decrypt(data, with: unlockedKeys) else { return NotePeek(problem: "This Mac's key does not open that snapshot.") }
            data = plain
        }
        let decoded = TextCodec.decode(data)
        return decoded.readOnlyReason == nil ? NotePeek(text: decoded.text) : NotePeek(problem: "That snapshot is not text Margin can read.")
    }

    /// Every open task across notes (M24.24), as `OpenTasks.list` reads them.
    func listTasks(limit: Int = OpenTasks.limit) async -> TaskList {
        guard let store else { return TaskList(notes: [], more: 0) }
        return await OpenTasks.list(among: notes, index: index, store: store, limit: limit)
    }

    /// Opens a listed note with the caret at the words of its open task `request.text`, the one
    /// nearest `request.line`, since lines move after the list was read. A task no longer open
    /// opens the note at its top and says so.
    func openTask(_ request: OpenTask) async {
        guard let store, let meta = notes.first(where: { $0.id == request.id }) else { return }
        let text = (try? await store.peek(request.id))?.text ?? ""
        let offset = OpenTasks.offset(of: request.text, near: request.line, in: text)
        await open(request.id, at: offset)
        if offset == nil { _ = try? await editor.send(.notice(Notice(text: "That task is no longer open in \(meta.title)."))) }
    }

    /// Makes each unlinked mention of the open note in `request.note` a wikilink (M24.221), over
    /// the bytes Margin read and after a snapshot, then says what it did. The folder event that
    /// follows sends the footer's lists again, with that note among the linking ones.
    func linkMentions(_ request: LinkMentions) async {
        guard let store, let open = openNote, request.id == open, request.epoch == epoch, request.note != open, notes.contains(where: { $0.id == request.note }) else { return }
        let title = { (id: NoteID) in self.notes.first { $0.id == id }?.title ?? ((id.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension }
        let say = { (text: String) async in _ = try? await self.editor.send(.notice(Notice(text: text))) }
        let (name, named) = (title(request.note), title(open))
        guard let note = try? await store.peek(request.note), note.readOnlyReason == nil else {
            await say("\(name) opens read-only or could not be read, so Margin left it alone.")
            return
        }
        let (text, count) = UnlinkedMentions.linked(note.text, title: named, target: LinkRoute.wikilinkTarget(for: open, among: notes))
        guard count > 0 else {
            await say("\(name) no longer mentions \(named).")
            return
        }
        do {
            guard try await store.write(request.note, text: text, ifStill: note.diskDigest) != nil else {
                await say("\(name) changed on disk meanwhile, so Margin left it alone.")
                return
            }
        } catch {
            log.error("could not link mentions in \(request.note.relativePath, privacy: .public): \(String(describing: error), privacy: .public)")
            await say("Margin could not write \(name).")
            return
        }
        await apply(FolderEvents(paths: [store.root.appendingPathComponent(request.note.relativePath).path], rescan: false), from: store)
        await say(count == 1 ? "Linked 1 mention of \(named) in \(name)." : "Linked \(count) mentions of \(named) in \(name).")
    }

    /// The other notes that name `id`'s title outside links, code and front matter, most mentions
    /// first (M24.22). The index names the notes whose folded text holds the title, and each is read.
    private func unlinkedMentions(of id: NoteID) async -> [MentionNote] {
        guard let store else { return [] }
        let title = notes.first { $0.id == id }?.title ?? ((id.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension
        var found: [MentionNote] = []
        for other in await index.notes(holding: [title]) where other != id {
            guard let note = try? await store.peek(other) else { continue }
            let count = UnlinkedMentions.count(of: title, in: note.text)
            guard count > 0 else { continue }
            let meta = notes.first { $0.id == other }
            found.append(MentionNote(id: other, title: meta?.title ?? ((other.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension, folder: meta?.folder ?? (other.relativePath as NSString).deletingLastPathComponent, count: count))
        }
        return found.sorted { $0.count != $1.count ? $0.count > $1.count : $0.title.localizedStandardCompare($1.title) == .orderedAscending }
    }

    private func apply(_ events: FolderEvents, from store: NoteStore) async {
        guard self.store === store else { return }
        if events.rescan {
            let listed = Set(notes.map(\.id))
            guard let scanned = try? await store.scan(), self.store === store else { return }
            let atScan = Dictionary(notes.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            let kept = Set(scanned.map(\.id))
            let before = Set(notes.map(\.id))
            history.forget(before.subtracting(kept))
            await followPins(gone: before.subtracting(kept), candidates: scanned.map(\.id).filter { !before.contains($0) }, store: store)
            await index.build(root: store.root, notes: scanned)
            await reached(.indexed)
            await notesChanged()
            await sendDefinitions()
            guard self.store === store else { return }
            // An update can finish inside the awaits since the scan, and what it added or removed
            // is newer than the scan.
            let now = Set(notes.map(\.id))
            let added = notes.filter { !listed.contains($0.id) && !kept.contains($0.id) }
            // A note the list holds differently than when the scan ended was read again by such an
            // update, later than the scan read it, so its modified time and size stand (M16.F6).
            let reread = Dictionary(notes.filter { atScan[$0.id] != $0 }.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            notes = scanned.filter { now.contains($0.id) || !listed.contains($0.id) }.map { reread[$0.id] ?? $0 } + added
            await restoreHeldPins(store: store)
            if let open = openNote {
                await openNoteLeft(open, gone: !kept.contains(open), candidates: scanned.map(\.id).filter { !before.contains($0) })
            }
            if let open = openNote, kept.contains(open) { await openNoteBack() }
        } else {
            let changes = await store.changes(at: events.paths)
            guard self.store === store else { return }
            // A note iCloud took back keeps the text the index holds. One that came in that way is found by its title until it is here.
            let arrived = changes.waiting.filter { meta in !notes.contains { $0.id == meta.id } }
            let gone = Set(notes.filter { note in
                changes.gone.contains { note.id.relativePath == $0 || note.id.relativePath.hasPrefix($0 + "/") }
            }.map(\.id))
            history.forget(gone)
            await index.remove(Array(gone))
            for id in gone { await semantic?.remove(id) }
            await followPins(gone: gone, candidates: changes.updated.map(\.meta.id), store: store)
            await index.update(changes.updated.map { (meta: $0.meta, text: $0.text) } + arrived.map { (meta: $0, text: "") })
            for note in changes.updated { await refreshSemantic(note.meta.id, text: note.text) }
            await refreshSections(gone: gone, updated: changes.updated)
            await reached(.indexed)
            if !gone.isEmpty || !changes.updated.isEmpty || !arrived.isEmpty { await notesChanged() }
            if let path = settings.calcDefinitions,
               changes.updated.contains(where: { $0.meta.id.relativePath == path }) || changes.gone.contains(where: { path == $0 || path.hasPrefix($0 + "/") }) {
                await sendDefinitions()
            }
            guard self.store === store else { return }
            // Built after the last await, or a list from before it would drop what another update added.
            var byID = Dictionary(notes.filter { !gone.contains($0.id) }.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            for note in changes.updated { byID[note.meta.id] = note.meta }
            for meta in changes.waiting { byID[meta.id] = meta }
            notes = Array(byID.values)
            let updated = changes.updated.map(\.meta.id)
            await refreshPinInodes(of: updated, store: store)
            await restoreHeldPins(store: store)
            if let open = openNote {
                let isGone = changes.gone.contains { open.relativePath == $0 || open.relativePath.hasPrefix($0 + "/") }
                await openNoteLeft(open, gone: isGone, candidates: updated)
            }
            if let open = openNote, updated.contains(open) { await openNoteBack() }
        }
        if let pending = downloading, openNote == pending, notes.contains(where: { $0.id == pending && !$0.isPlaceholder }), await store.isHere(pending), downloading == pending {
            stopWaitingForDownload()
            await open(pending)
        }
        // A rescan may follow lost events, and moving `.margin` takes the rules with it.
        if events.rescan || events.paths.contains(where: { $0.hasSuffix("/.margin/ai.json") || $0.hasSuffix("/.margin") }) { startSectionStore() }
        // The list holds what came and went only now, after notesChanged told the page (M41.13).
        await updateSpotlight()
        await search(query)
        await sealArrivals(in: store)
    }

    private func use(_ folder: URL) async {
        snapshotsRoot = snapshotsOverride ?? SnapshotStore.root(for: folder, in: snapshotsBase)
        backupsRoot = backupsOverride ?? SnapshotStore.root(for: folder, in: backupsBase)
        startBackups(BackupStore(root: backupsRoot, source: folder))
        let store = NoteStore(
            root: folder, extensions: settings.extensions, attachmentsFolder: settings.attachmentsFolder,
            snapshots: SnapshotStore(root: snapshotsRoot), startDownload: startDownload, trashItem: trashItem, isDataless: isDataless
        )
        self.store = store
        self.folder = folder
        workspaces.opened(folder)
        onWorkspacesChanged()
        Task { [weak self] in await self?.refreshWorkspaces() }
        // A definitions note saved before M14.F4 recorded no folder, and belongs to the first one opened.
        if settings.calcDefinitions != nil, settings.calcDefinitionsFolder == nil { settings.calcDefinitionsFolder = PinStore.key(for: folder) }
        lastAcross = []
        agentEpoch += 1
        noteWrites = []
        unsealed = [:]
        lastBulk = []
        // A note at the same path in another folder is another note (M16.F2).
        history = History()
        let dropsProposals = !agentProposals.isEmpty
        agentProposals = []
        semanticBuild?.cancel()
        semantic = nil
        sectionBuild?.cancel()
        sectionScan?.cancel()
        sectionScan = nil
        scanSwitch = PDFScanSwitch()
        sectionStore = nil
        clearRelated()
        notesListed = false
        openNote = nil
        pinned = []
        onFolderReady?()
        // Left on the page, a new note's proposal would land in this folder.
        if dropsProposals { await sendProposals() }
        do {
            try await store.pruneSnapshots()
        } catch {
            log.error("could not prune snapshots: \(String(describing: error), privacy: .public)")
        }
        if snapshotsOverride == nil {
            do {
                let left = try SnapshotStore.pruneEarlierLayout(in: snapshotsBase, now: now())
                if left > 0 { log.notice("kept \(left) snapshots from before M8.10, under 7 days old, in \(self.snapshotsBase.path, privacy: .public)") }
            } catch {
                log.error("could not prune snapshots from before M8.10: \(String(describing: error), privacy: .public)")
            }
        }
        await watch(folder, store: store)
        await sendSavedCommands()
        await sendTemplates()
        await sendSnippets()
        await sendSchemaConfig()
        await sendHooks()
        await sendOwnTheme()
        do {
            let scanned = try await store.scan()
            await reached(.folderScanned)
            // A later folder switch that finished meanwhile keeps its own list.
            guard self.store === store else { return }
            notes = scanned
            notesListed = true
            await loadPins(for: folder, store: store)
            await search(query)
            let last = workspaces.lastNote(in: folder).flatMap { id in notes.first { $0.id == id } }
            if let first = last ?? notes.max(by: { $0.modified < $1.modified }) { await open(first.id) }
            await index.build(root: folder, notes: notes)
            await notesChanged()
            // The page drops the last folder's definitions when this one has none.
            await sendDefinitions(cleared: definitionsShown)
            startSemanticIndex()
            startSectionStore()
            if !query.isEmpty { await search(query) }
        } catch {
            log.error("could not scan \(folder.path, privacy: .public): \(String(describing: error), privacy: .public)")
        }
    }
}
