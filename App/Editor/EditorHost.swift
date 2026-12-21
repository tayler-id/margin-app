#if os(macOS)
import AppKit
#else
import UIKit
#endif
import OSLog
import WebKit

private let log = Logger(subsystem: "com.tayler.margin", category: "editor")

/// Serves the bundled editor page from margin-app://app/ so nothing loads from the network.
final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL
    /// Whether the page's CSP lets remote images load. A change takes effect when the page loads again.
    @MainActor var remoteImages = true

    init(root: URL) {
        self.root = root
    }

    /// The response headers for a bundled file. The page's HTML carries the CSP header.
    static func headers(for file: URL, length: Int, remoteImages: Bool) -> [String: String] {
        var headers = ["Content-Type": WebResource.mimeType(for: file), "Content-Length": String(length)]
        if file.lastPathComponent == HTMLFrameShell.name {
            headers["Content-Security-Policy"] = HTMLFrameShell.policy
        } else if file.pathExtension == "html" {
            headers["Content-Security-Policy"] = ContentSecurityPolicy.header(remoteImages: remoteImages)
        }
        return headers
    }

    @MainActor func headers(for file: URL, length: Int) -> [String: String] {
        Self.headers(for: file, length: length, remoteImages: remoteImages)
    }

    @MainActor func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, let file = WebResource.resolve(url, in: root), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let headers = headers(for: file, length: data.count)
        if let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
            task.didReceive(response)
        }
        task.didReceive(data)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}

/// Serves images and attachments from the notes root at margin-file:///<path>, through NoteFileResource.
final class NoteFileSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: @MainActor () -> URL?
    /// The loads still waiting on their read. WebKit raises on a call to a task it stopped.
    @MainActor private var running: Set<ObjectIdentifier> = []

    init(root: @escaping @MainActor () -> URL?) {
        self.root = root
    }

    /// Serves an image under the notes folder, read off the main actor, so a large file never
    /// holds the panel, and only up to the size the export inlines (M10-P2-4). The page shows
    /// these files as images alone, so a note or a dotfile is not served.
    @MainActor func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, let root = root(), let file = NoteFileResource.resolve(url, in: root), NoteKinds.imageExtensions.contains(file.pathExtension.lowercased()) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let key = ObjectIdentifier(task)
        running.insert(key)
        Task { @MainActor in
            let data = await Task.detached { Self.image(at: file) }.value
            guard running.remove(key) != nil else { return }
            guard let data else {
                task.didFailWithError(URLError(.fileDoesNotExist))
                return
            }
            let headers = ["Content-Type": WebResource.mimeType(for: file), "Content-Length": String(data.count)]
            if let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) {
                task.didReceive(response)
            }
            task.didReceive(data)
            task.didFinish()
        }
    }

    @MainActor func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {
        running.remove(ObjectIdentifier(task))
    }

    nonisolated private static func image(at file: URL) -> Data? {
        guard let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= InlinedImages.largest else { return nil }
        return try? Data(contentsOf: file)
    }
}

/// How AppModel talks to the editor page, so tests can stand in for the web view.
@MainActor protocol EditorChannel: AnyObject {
    @discardableResult
    func send(_ message: NativeToWeb) async throws -> Any?
    /// Loads the page again, allowing or refusing remote images.
    func reload(remoteImages: Bool)
}

/// In Debug builds accessibility exposes the loaded bundle hash here, so the e2e suite can compare
/// it with App/Resources/Web/bundle-hash.txt and fail on a stale bundle.
#if os(macOS)
final class EditorContainerView: NSView {
    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .group }
}
#else
/// The phone's holder for the one web view (M37.4), which UIKit draws as a group of its own.
final class EditorContainerView: UIView {}
#endif

/// Owns the one WKWebView, created and loaded at launch and never torn down, because a cold
/// load takes 160 to 220 ms on this Mac.
@MainActor final class EditorHost: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate, EditorChannel {
    let container = EditorContainerView()
    private(set) var webView: WKWebView
    private let configuration: WKWebViewConfiguration
    #if PERF_PROBES
    /// The editor's WebContent process, read through WebKit's `_webProcessIdentifier`, or 0.
    var webProcessIdentifier: Int32 {
        guard webView.responds(to: NSSelectorFromString("_webProcessIdentifier")) else { return 0 }
        return (webView.value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value ?? 0
    }
    #endif
    let scheme: AppSchemeHandler
    private(set) var loadedBundleHash: String?
    private var readyWaiters: [CheckedContinuation<Void, Never>] = []
    /// Called for every save message the page posts. What it returns is the page's reply.
    var onSave: ((Save) async -> SaveResult)?
    /// Called when the page is ready again after its web content process died.
    var onReloaded: (() -> Void)?
    /// Called with a note's relative path when the page follows a link to it.
    var onOpenNote: ((String) -> Void)?
    /// The kinds of file the folder lists as notes, which a navigation in the page may open (M10-P3-3).
    var noteExtensions: () -> Set<String> = { ["md", "markdown"] }
    /// A link clicked in the preview, as written in the note.
    var onOpenLink: ((String) -> Void)?
    /// A wikilink clicked in the preview, and whether a missing note should be made for it.
    var onOpenWikiLink: ((String, Bool) -> Void)?
    /// Link from the footer's list of unlinked mentions (M24.221).
    var onLinkMentions: ((LinkMentions) async -> Void)?
    /// The open note's section at the caret, for the Related list (M41.2).
    var onCaretSection: ((CaretSection) async -> Void)?
    /// A chat turn, answered with chatText and one chatDone (M41.3).
    var onChatSend: ((ChatSend) -> Void)?
    var onChatToolAnswer: ((ChatToolAnswer) -> Void)?
    var onChatClose: ((ChatClose) -> Void)?
    var onChatList: (() -> ChatList)?
    var onChatOpen: ((String) -> ChatOpened)?
    /// What each note or folder `@` picked would send, as the folder's rules let it (M41.4).
    var onChatAdd: ((ChatAdd) async -> ChatAdded)?
    var onChatFind: ((ChatFind) async -> ChatFound)?
    var onChatSave: ((String) async -> ChatSaved)?
    var onRecognizeText: ((RecognizeTextRequest) async -> TextRecognized)?
    var onImageToDescribe: ((ImageRequest) async -> ImageToDescribe)?
    var onAIComplete: ((AICompleteRequest) async -> AICompletion)?
    var onDescribeImage: ((ImageRequest) async -> ImageDescribed)?
    /// The page is about to go, or has gone, with whatever it was running.
    var onPageGone: (() -> Void)?
    /// The page asked for an AI run, or to stop one.
    var onAIPrepare: (() async -> AIPrepared)?
    var onAgentDone: (([Int]) -> Void)?
    var onDependsRead: (() async -> [DependsRow])?
    var onAskRead: ((String) async -> AskNotes)?
    var onQueryTarget: ((String) async -> QueryTargetReply)?
    var onRunQuery: ((RunQuery) async -> QueryReply)?
    var onImportSchema: ((String) async -> SchemaReply)?
    var onEvaluateBase: ((EvaluateBase) async -> BaseRows)?
    var onReadNote: ((NoteID) async -> NoteRead)?
    var onPeekNote: ((NoteID) async -> NotePeek)?
    /// The note a hovered link names (M24.23).
    var onPeekLink: ((PeekLink) async -> LinkPeek)?
    /// Every open task across notes, and opening one at its line (M24.24).
    var onListTasks: (() async -> TaskList)?
    var onReadAgentFiles: (() async -> AgentFileList)?
    var onShowAgentFile: ((String) async -> Void)?
    /// Saved layouts (M24.60).
    var onListLayouts: (() async -> LayoutList)?
    var onSaveLayout: ((SaveLayout) async -> LayoutSaved)?
    var onLoadLayout: ((String) async -> PageLayout)?
    var onDeleteLayout: ((String) async -> Void)?
    /// Switch Workspace… (M34.3).
    var onListWorkspaces: (() async -> WorkspaceList)?
    var onSwitchWorkspace: ((String) async -> WorkspaceSwitched)?
    /// Run in a code block (M35.3).
    var onRunCode: ((RunCode) async -> CodeReply)?
    var onStopCode: ((StopCode) async -> Void)?
    /// Insert Snippet from Repository… (M36.4).
    var onListRepositories: (() async -> RepositoryList)?
    var onPickRepoFile: ((PickRepoFile) async -> RepoFilePicked)?
    var onReadRepoLines: ((ReadRepoLines) async -> RepoLines)?
    var onListAffected: (() async -> AffectedDocs)?
    var onOpenAffected: ((OpenAffected) async -> Void)?
    var onOpenTask: ((OpenTask) async -> Void)?
    /// Export Section… (M24.321).
    var onExportSection: ((ExportSection) async -> Void)?
    /// A note's snapshots, and one snapshot's text (M24.26).
    var onListSnapshots: ((NoteID) async -> SnapshotList)?
    var onReadEditorConfigs: ((NoteID) async -> EditorConfigs)?
    var onReadProjectFile: ((ReadProjectFile) async -> ProjectFile)?
    var onReadValeFiles: ((NoteID) async -> ValeFiles)?
    var onReadSnapshot: ((ReadSnapshot) async -> NotePeek)?
    /// The backups, a backup's notes, a restore, and Show in Finder (M24.271).
    var onListBackups: (() async -> BackupList)?
    var onListBackupNotes: ((String) async -> BackupNotes)?
    var onRestoreFromBackup: ((RestoreFromBackup) async -> BackupRestored)?
    var onShowBackup: ((String) async -> Void)?
    var onWriteNote: ((WriteNote) async -> NoteWritten)?
    /// Names and keeps a recorded macro (M32.6).
    var onSaveMacro: ((SaveMacro) async -> MacroSaved)?
    var onUndoNoteWrite: ((UndoNoteWrite) async -> NoteWritten)?
    var onCancelQuery: ((String) -> Void)?
    /// The page asked for the editor, the preview or both.
    var onShowMode: ((EditorMode) -> Void)?
    var onCopyText: ((String) -> Void)?
    var onAcrossRead: (([NoteID]) async -> AcrossNotes)?
    var onAcrossApply: (([AcrossEdit]) async -> AcrossResult)?
    var onAcrossUndo: (() async -> AcrossResult)?
    var onAIRun: ((AIRun) -> Void)?
    var onAICancel: ((AICancel) -> Void)?
    /// The palette closed, saying what it ran.
    var onPaletteClosed: ((PaletteClosed) -> Void)?
    /// Every note, for `[[` completion.
    var onListNotes: (() -> [NoteID])?
    /// The template the user chose for a new note, by name.
    var onNewNoteFromTemplate: ((String) -> Void)?
    var onNewBlankNote: (() -> Void)?
    /// The clipboard's plain text, for a snippet that prints `$CLIPBOARD`.
    var onReadClipboard: (() -> String)?
    /// Writes a pasted or dropped image and answers with its path from the notes root.
    var onPasteImage: ((PasteImage) async throws -> PasteImageResult)?
    /// Asks the user for a heading's new name and answers the open note's edits (M16.8).
    var onRenameHeading: ((RenameHeading) async -> HeadingRenamed)?
    var onMoveSection: ((MoveSection) async -> HeadingRenamed)?
    var onMergeNote: ((MergeNote) async -> Void)?
    /// Renames a table or a column across notes and answers the open note's edits (M22.5).
    var onRenameSchemaName: ((RenameSchemaName) async -> SchemaNameRenamed)?
    /// The notes folder, which margin-file:// serves from.
    var notesRoot: URL?
    /// The plugins turned on for the notes folder, which margin-plugin:// serves and frames may load (M32.3).
    var pluginsOn: () -> Set<String> = { [] }
    private var reloading = false
    /// Called when the page stopped answering, before its process is ended and the page loaded again (M38.F1).
    var onHung: (() -> Void)?
    /// Whether the watchdog asks the page for answers, such as while Margin's window shows.
    var watching: () -> Bool = { true }
    private var watchdog: PageWatchdog?
    private let page: URL = {
        var page = URLComponents()
        page.scheme = WebResource.scheme
        page.host = WebResource.host
        page.path = "/index.html"
        return page.url ?? URL(fileURLWithPath: "/")
    }()

    /// Puts a web view in the container, filling it, with this host as its navigation delegate.
    private func attach(_ view: WKWebView) {
        view.navigationDelegate = self
        #if os(macOS)
        view.setValue(false, forKey: "drawsBackground")
        #else
        view.isOpaque = false
        view.backgroundColor = .clear
        #endif
        view.translatesAutoresizingMaskIntoConstraints = false
        container.addSubview(view)
        NSLayoutConstraint.activate([
            view.topAnchor.constraint(equalTo: container.topAnchor),
            view.bottomAnchor.constraint(equalTo: container.bottomAnchor),
            view.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            view.trailingAnchor.constraint(equalTo: container.trailingAnchor),
        ])
    }

    /// A new web view, with its own process, in place of one whose page stopped answering, where its
    /// process cannot be ended, as on the phone (M38.F3). Loading the page again in the hung process
    /// brings nothing back.
    private func replaceWebView() {
        onPageGone?()
        webView.navigationDelegate = nil
        webView.removeFromSuperview()
        let fresh = WKWebView(frame: .zero, configuration: configuration)
        webView = fresh
        attach(fresh)
        loadedBundleHash = nil
        reloading = true
        watchdog?.reset()
        fresh.load(URLRequest(url: page))
    }

    /// The page stopped answering, such as under an HTML block whose script never yields (M38.F1). The
    /// app is told first, so it can hold the open note's scripts, and then the page's process is ended,
    /// which loads the page again through `webViewWebContentProcessDidTerminate`.
    private func pageHung() {
        log.error("the editor page stopped answering; ending its process")
        onHung?()
        #if os(macOS)
        let pid = (webView.value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value ?? 0
        if webView.responds(to: NSSelectorFromString("_webProcessIdentifier")), pid > 0 {
            kill(pid, SIGKILL)
            return
        }
        #endif
        replaceWebView()
    }

    /// The page is gone with its process, so it is not ready until it loads again and says so.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        watchdog?.reset()
        log.error("the editor's web content process died; reloading the page")
        onPageGone?()
        loadedBundleHash = nil
        reloading = true
        webView.load(URLRequest(url: page))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        switch NavigationDecision.decide(action.request.url, isMainFrame: action.targetFrame?.isMainFrame ?? false, page: page, noteExtensions: noteExtensions(), plugins: pluginsOn()) {
        case .allow:
            decisionHandler(.allow)
        case .cancel:
            decisionHandler(.cancel)
        case .openExternally(let url):
            decisionHandler(.cancel)
            #if os(macOS)
            NSWorkspace.shared.open(url)
            #else
            UIApplication.shared.open(url)
            #endif
        case .openNote(let path):
            decisionHandler(.cancel)
            onOpenNote?(path)
        }
    }

    init(webRoot: URL, remoteImages: Bool = true, watch: PageWatchdog.Timing = .standard) {
        let configuration = WKWebViewConfiguration()
        scheme = AppSchemeHandler(root: webRoot)
        scheme.remoteImages = remoteImages
        configuration.setURLSchemeHandler(scheme, forURLScheme: WebResource.scheme)
        var notes: (() -> URL?)?
        configuration.setURLSchemeHandler(NoteFileSchemeHandler(root: { notes?() }), forURLScheme: NoteFileResource.scheme)
        var plugins: (() -> Set<String>)?
        configuration.setURLSchemeHandler(PluginSchemeHandler(web: webRoot, root: { notes?() }, on: { plugins?() ?? [] }), forURLScheme: PluginResource.scheme)
        self.configuration = configuration
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        notes = { [weak self] in self?.notesRoot }
        plugins = { [weak self] in self?.pluginsOn() ?? [] }
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "margin")
        #if os(macOS)
        container.setAccessibilityIdentifier("EditorHost")
        container.setAccessibilityLabel("Note editor")
        #else
        container.accessibilityIdentifier = "EditorHost"
        container.accessibilityLabel = "Note editor"
        #endif
        attach(webView)
        webView.load(URLRequest(url: page))
        let watchdog = PageWatchdog(timing: watch, ping: { [weak self] in
            _ = try? await self?.webView.callAsyncJavaScript("return 1", contentWorld: .page)
        }, watching: { [weak self] in
            guard let self, self.loadedBundleHash != nil else { return false }
            return self.watching()
        }, hung: { [weak self] in self?.pageHung() })
        self.watchdog = watchdog
        watchdog.start()
    }

    func reload(remoteImages: Bool) {
        onPageGone?()
        scheme.remoteImages = remoteImages
        loadedBundleHash = nil
        reloading = true
        webView.load(URLRequest(url: page))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        let origin = message.frameInfo.securityOrigin
        guard MessageSender.accepts(isMainFrame: message.frameInfo.isMainFrame, scheme: origin.protocol, host: origin.host) else {
            log.error("dropped a message from a frame that is not the editor page's, \(origin.protocol, privacy: .public)://\(origin.host, privacy: .public)")
            return (nil, "Margin takes messages from the editor page alone")
        }
        return await receive(message.body)
    }

    /// Applies one message the page posted and returns the reply and error for the page.
    func receive(_ body: Any) async -> (Any?, String?) {
        do {
            let message = try decodeWebToNative(body)
            switch message {
            case .ready(let ready):
                guard loadedBundleHash == nil else {
                    log.error("ignored a second ready, bundleHash=\(ready.bundleHash, privacy: .public)")
                    return (nil, nil)
                }
                loadedBundleHash = ready.bundleHash
                // The e2e suite reads the hash here. VoiceOver would read it aloud, so Release leaves it out.
                #if DEBUG && os(macOS)
                container.setAccessibilityValue(ready.bundleHash)
                #elseif DEBUG
                container.accessibilityValue = ready.bundleHash
                #endif
                log.notice("ready bundleHash=\(ready.bundleHash, privacy: .public)")
                readyWaiters.forEach { $0.resume() }
                readyWaiters.removeAll()
                if reloading {
                    reloading = false
                    onReloaded?()
                }
            case .save(let save):
                let result = await onSave?(save) ?? SaveResult(outcome: .failed, reason: "Margin is not ready to save yet.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(result)), nil)
            case .openLink(let link):
                onOpenLink?(link.href)
            case .openWikiLink(let link):
                onOpenWikiLink?(link.target, link.create)
            case .linkMentions(let request):
                await onLinkMentions?(request)
            case .caretSection(let section):
                await onCaretSection?(section)
                return (nil, nil)
            case .chatSend(let turn):
                onChatSend?(turn)
                return (nil, nil)
            case .chatToolAnswer(let answer):
                onChatToolAnswer?(answer)
                return (nil, nil)
            case .chatClose(let close):
                onChatClose?(close)
                return (nil, nil)
            case .chatList:
                let reply = onChatList?() ?? ChatList(chats: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .chatOpen(let open):
                let reply = onChatOpen?(open.chat) ?? ChatOpened(turns: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .chatAdd(let add):
                let reply = await onChatAdd?(add) ?? ChatAdded(rows: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .chatFind(let find):
                let reply = await onChatFind?(find) ?? ChatFound(passages: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .chatSave(let save):
                let reply = await onChatSave?(save.chat) ?? ChatSaved(problem: "Margin could not save that chat.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .recognizeText(let request):
                let reply = await onRecognizeText?(request) ?? TextRecognized(problem: "Margin could not read that file.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .aiComplete(let request):
                let reply = await onAIComplete?(request) ?? AICompletion(text: "")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .imageToDescribe(let request):
                let reply = await onImageToDescribe?(request) ?? ImageToDescribe(problem: "Margin could not read that image.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .describeImage(let request):
                let reply = await onDescribeImage?(request) ?? ImageDescribed(problem: "Margin could not read that image.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .listTasks:
                let reply = await onListTasks?() ?? TaskList(notes: [], more: 0)
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .readAgentFiles:
                let reply = await onReadAgentFiles?() ?? AgentFileList(files: [], tooBig: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .showAgentFile(let request):
                await onShowAgentFile?(request.path)
            case .listLayouts:
                let reply = await onListLayouts?() ?? LayoutList(layouts: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .saveLayout(let request):
                let reply = await onSaveLayout?(request) ?? LayoutSaved(replaced: false)
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .loadLayout(let request):
                let reply = await onLoadLayout?(request.name) ?? PageLayout(problem: "Margin could not load that layout.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .deleteLayout(let request):
                await onDeleteLayout?(request.name)
            case .listWorkspaces:
                let reply = await onListWorkspaces?() ?? WorkspaceList(workspaces: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .runCode(let request):
                let reply = await onRunCode?(request) ?? CodeReply(problem: "Margin could not run this.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .stopCode(let request):
                await onStopCode?(request)
            case .listRepositories:
                let reply = await onListRepositories?() ?? RepositoryList(repositories: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .pickRepoFile(let request):
                let reply = await onPickRepoFile?(request) ?? RepoFilePicked()
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .readRepoLines(let request):
                let reply = await onReadRepoLines?(request) ?? RepoLines(problem: "Margin could not read the repository.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .listAffected:
                let reply = await onListAffected?() ?? AffectedDocs(rows: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .openAffected(let request):
                await onOpenAffected?(request)
            case .switchWorkspace(let request):
                let reply = await onSwitchWorkspace?(request.path) ?? WorkspaceSwitched(problem: "Margin could not switch workspaces.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .openTask(let request):
                await onOpenTask?(request)
            case .exportSection(let request):
                await onExportSection?(request)
            case .listSnapshots(let request):
                let reply = await onListSnapshots?(request.id) ?? SnapshotList(snapshots: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .readEditorConfigs(let request):
                let reply = await onReadEditorConfigs?(request.id) ?? EditorConfigs(files: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .readProjectFile(let request):
                let reply = await onReadProjectFile?(request) ?? ProjectFile(problem: "Margin could not read that file.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .readValeFiles(let request):
                let reply = await onReadValeFiles?(request.id) ?? ValeFiles(problem: "Margin could not read the Vale files.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .readSnapshot(let request):
                let reply = await onReadSnapshot?(request) ?? NotePeek(problem: "Margin could not read that snapshot.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .listBackups:
                let reply = await onListBackups?() ?? BackupList(backups: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .listBackupNotes(let request):
                let reply = await onListBackupNotes?(request.name) ?? BackupNotes(problem: "Margin has no such backup.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .restoreFromBackup(let request):
                let reply = await onRestoreFromBackup?(request) ?? BackupRestored(said: "Margin could not restore that note.", failed: true)
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .showBackup(let request):
                await onShowBackup?(request.name)
            case .listNotes:
                let reply = NoteListResult(ids: onListNotes?() ?? [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .readClipboard:
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(ClipboardResult(text: onReadClipboard?() ?? ""))), nil)
            case .pasteImage(let image):
                guard let onPasteImage else { return (nil, "Margin is not ready to paste images yet.") }
                do {
                    let result = try await onPasteImage(image)
                    return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(result)), nil)
                } catch {
                    return (nil, error.localizedDescription)
                }
            case .mergeNote(let request):
                await onMergeNote?(request)
            case .moveSection(let request):
                let reply = await onMoveSection?(request) ?? HeadingRenamed(edits: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .renameHeading(let request):
                let reply = await onRenameHeading?(request) ?? HeadingRenamed(edits: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .renameSchemaName(let request):
                let reply = await onRenameSchemaName?(request) ?? SchemaNameRenamed(edits: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .paletteClosed(let closed):
                onPaletteClosed?(closed)
            case .aiPrepare:
                let reply = await onAIPrepare?() ?? AIPrepared(refusal: "AI is not ready yet.", context: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .agentDone(let done):
                onAgentDone?(done.ids)
            case .aiDependsRead:
                let reply = DependsRows(rows: await onDependsRead?() ?? [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .aiAskRead(let read):
                let reply = await onAskRead?(read.question) ?? AskNotes(passages: [], context: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .queryTarget(let read):
                let reply = await onQueryTarget?(read.connection) ?? QueryTargetReply()
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .runQuery(let query):
                let reply = await onRunQuery?(query) ?? QueryReply(failure: "Margin could not run this.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .importSchema(let read):
                let reply = await onImportSchema?(read.connection) ?? SchemaReply(failure: "Margin could not read this schema.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .evaluateBase(let request):
                let reply = await onEvaluateBase?(request) ?? BaseRows()
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .openNote(let open):
                onOpenNote?(open.id)
                return (nil, nil)
            case .newNoteFromTemplate(let request):
                onNewNoteFromTemplate?(request.template)
                return (nil, nil)
            case .newBlankNote:
                onNewBlankNote?()
                return (nil, nil)
            case .readNote(let read):
                let reply = await onReadNote?(read.id) ?? NoteRead(problem: "Margin could not read \(read.id.relativePath).")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .peekNote(let peek):
                let reply = await onPeekNote?(peek.id) ?? NotePeek(problem: "Margin could not read \(peek.id.relativePath).")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .peekLink(let link):
                let reply = await onPeekLink?(link) ?? LinkPeek(problem: "Margin could not read that note.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .writeNote(let write):
                let reply = await onWriteNote?(write) ?? NoteWritten(problem: "Margin could not write \(write.id.relativePath).")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .saveMacro(let macro):
                let reply = await onSaveMacro?(macro) ?? MacroSaved(problem: "Margin could not keep this macro.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .undoNoteWrite(let undo):
                let reply = await onUndoNoteWrite?(undo) ?? NoteWritten(problem: "Margin no longer holds this edit, so it left the note alone.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .cancelQuery(let cancel):
                onCancelQuery?(cancel.connection)
                return (nil, nil)
            case .showMode(let show):
                onShowMode?(show.mode)
                return (nil, nil)
            case .copyText(let copy):
                onCopyText?(copy.text)
                return (nil, nil)
            case .aiAcrossRead(let read):
                let reply = await onAcrossRead?(read.ids) ?? AcrossNotes(notes: [], context: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .aiAcrossApply(let apply):
                let reply = await onAcrossApply?(apply.edits) ?? AcrossResult(applied: [], held: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .aiAcrossUndo:
                let reply = await onAcrossUndo?() ?? AcrossResult(applied: [], held: [])
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply)), nil)
            case .aiRun(let run):
                onAIRun?(run)
            case .aiCancel(let cancel):
                onAICancel?(cancel)
            case .perf:
                log.error("unhandled page message \(message.type, privacy: .public)")
            }
            return (nil, nil)
        } catch {
            log.error("refused a page message: \(refusalReason(error), privacy: .public)")
            return (nil, refusalReason(error))
        }
    }

    /// Sends one message to window.margin.receive once the page is ready, and returns its reply.
    func waitUntilReady() async {
        if loadedBundleHash == nil {
            await withCheckedContinuation { readyWaiters.append($0) }
        }
    }

    @discardableResult
    func send(_ message: NativeToWeb) async throws -> Any? {
        await waitUntilReady()
        let json = try JSONSerialization.jsonObject(with: JSONEncoder().encode(message))
        return try await webView.callAsyncJavaScript("return await window.margin.receive(message)", arguments: ["message": json], contentWorld: .page)
    }
}
