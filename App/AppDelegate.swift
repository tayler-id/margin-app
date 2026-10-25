import AppKit
import OSLog

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    private let editor: EditorHost
    private let panel: PanelController
    private var statusItem: StatusItemController?
    #if DEBUG || PERF_PROBES
    private let launchOptions = LaunchOptions(arguments: CommandLine.arguments)
    #endif
    #if PERF_PROBES
    private let panelProbe = PanelOpenProbe()
    #endif

    override init() {
        editor = EditorHost(webRoot: Bundle.main.resourceURL?.appendingPathComponent("Web") ?? Bundle.main.bundleURL)
        panel = PanelController(editor: editor.container)
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = MainMenu.make()
        #if PERF_PROBES
        statusItem = StatusItemController { [panel, panelProbe] anchor in
            panelProbe.begin()
            panel.toggle(below: anchor)
        }
        panel.onOpened = { [panelProbe] window, focused in panelProbe.opened(window, focused: focused) }
        if let output = launchOptions.panelProbeOutput {
            Task { await runPanelProbe(writingTo: output) }
        }
        #else
        statusItem = StatusItemController { [panel] anchor in panel.toggle(below: anchor) }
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
