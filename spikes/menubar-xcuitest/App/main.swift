import AppKit
import WebKit

@MainActor final class Delegate: NSObject, NSApplicationDelegate, WKNavigationDelegate {
    var web: WKWebView!
    var start = 0.0
    nonisolated func webView(_ w: WKWebView, didFinish n: WKNavigation!) { MainActor.assumeIsolated { NSLog("SPIKE webview ready ms=%.1f", (CFAbsoluteTimeGetCurrent() - start) * 1000) } }
    var item: NSStatusItem!
    var panel: NSPanel!
    func applicationDidFinishLaunching(_ n: Notification) {
        item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        item.button?.title = "MDSpike"
        item.button?.setAccessibilityIdentifier("statusButton")
        item.button?.target = self
        item.button?.action = #selector(toggle)
        panel = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 420, height: 300), styleMask: [.titled, .nonactivatingPanel], backing: .buffered, defer: false)
        let field = NSTextField(string: "hello")
        field.setAccessibilityIdentifier("editor")
        field.frame = NSRect(x: 20, y: 20, width: 300, height: 24)
        panel.contentView?.addSubview(field)
        let t0 = CFAbsoluteTimeGetCurrent()
        web = WKWebView(frame: NSRect(x: 20, y: 60, width: 380, height: 200))
        web.navigationDelegate = self
        web.setAccessibilityIdentifier("web")
        web.loadHTMLString("<html><body><div id=ed contenteditable=true aria-label=webeditor style='min-height:150px'>web hello</div></body></html>", baseURL: nil)
        start = t0
        panel.contentView?.addSubview(web)
        let main = NSMenu()
        let editItem = NSMenuItem()
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editItem.submenu = edit
        main.addItem(editItem)
        NSApp.mainMenu = main
        if CommandLine.arguments.contains("-openPanel") { toggle() }
    }
    @objc func toggle() {
        if panel.isVisible { panel.orderOut(nil) } else { panel.center(); panel.makeKeyAndOrderFront(nil) }
    }
}
let app = NSApplication.shared
let d = Delegate()
app.delegate = d
app.run()
