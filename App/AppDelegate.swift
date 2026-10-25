import AppKit
import OSLog

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    private let editor: EditorHost
    private let panel: PanelController
    private var statusItem: StatusItemController?
    #if DEBUG
    private let launchOptions = LaunchOptions(arguments: CommandLine.arguments)
    #endif

    override init() {
        editor = EditorHost(webRoot: Bundle.main.resourceURL?.appendingPathComponent("Web") ?? Bundle.main.bundleURL)
        panel = PanelController(editor: editor.container)
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = MainMenu.make()
        statusItem = StatusItemController { [panel] anchor in panel.toggle(below: anchor) }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        #if DEBUG
        for command in urls.compactMap(DebugCommand.init(url:)) {
            switch command {
            case .toggle:
                panel.toggle(below: statusItem?.anchor)
            case .open(let path):
                openForTesting(path)
            }
        }
        #endif
    }

    #if DEBUG
    /// Reads a note straight from the notes root until NoteStore exists in M2.1.
    private func openForTesting(_ path: String) {
        let log = Logger(subsystem: "com.tayler.margin", category: "debug")
        guard let root = launchOptions.notesRoot, let text = try? String(contentsOf: root.appendingPathComponent(path), encoding: .utf8) else {
            log.error("margin://open could not read \(path, privacy: .public) under -MarginNotesRoot")
            return
        }
        let message = NativeToWeb.openDocument(OpenDocument(id: NoteID(relativePath: path), text: text, profile: .all))
        Task { [editor] in
            do { try await editor.send(message) } catch { log.error("openDocument failed: \(String(describing: error), privacy: .public)") }
        }
    }
    #endif
}
