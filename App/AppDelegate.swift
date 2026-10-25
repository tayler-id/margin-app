import AppKit

@MainActor final class AppDelegate: NSObject, NSApplicationDelegate {
    private let panel = PanelController()
    private var statusItem: StatusItemController?
    #if DEBUG
    private(set) var launchOptions = LaunchOptions(arguments: CommandLine.arguments)
    #endif

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = MainMenu.make()
        statusItem = StatusItemController { [panel] anchor in panel.toggle(below: anchor) }
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        #if DEBUG
        for url in urls where DebugCommand(url: url) == .toggle {
            panel.toggle(below: statusItem?.anchor)
        }
        #endif
    }
}
