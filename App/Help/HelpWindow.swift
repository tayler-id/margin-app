import AppKit
import WebKit

/// The guide in a window of its own (M39.3): the bundled help.html, served from margin-app://app/
/// as the editor page is, so it reads nothing from the network. Links that leave the guide open
/// in the default browser, and Open in Browser shows the same page on the public docs site.
@MainActor final class HelpWindow: NSObject, WKNavigationDelegate {
    static let docsSite = "https://tayler-id.github.io/margin-releases/"
    static let size = NSSize(width: 1100, height: 760)

    let webView: WKWebView
    private(set) var window: NSWindow?
    /// Puts the window in front. Tests replace it, so no window reaches the screen.
    var present: @MainActor (NSWindow) -> Void = { window in
        NSApp.activate()
        window.makeKeyAndOrderFront(nil)
    }
    private let open: @MainActor (URL) -> Void
    private let scheme: AppSchemeHandler
    private static let page = address(nil).withoutFragment

    init(webRoot: URL, open: @escaping @MainActor (URL) -> Void = { NSWorkspace.shared.open($0) }) {
        self.open = open
        scheme = AppSchemeHandler(root: webRoot)
        scheme.remoteImages = false
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(scheme, forURLScheme: WebResource.scheme)
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
        webView.setAccessibilityIdentifier("HelpPage")
    }

    /// The guide's address for a page, `help.html#/<slug>`, or its first page without one.
    static func address(_ slug: String?) -> URL {
        var page = URLComponents()
        page.scheme = WebResource.scheme
        page.host = WebResource.host
        page.path = "/help.html"
        page.fragment = "/" + (slug ?? "")
        return page.url ?? URL(fileURLWithPath: "/")
    }

    /// The docs site at the page the window shows, by the guide's `#/<slug>/<heading>` route.
    static func docsURL(for current: URL?) -> URL {
        let route = current?.fragment(percentEncoded: false) ?? ""
        var site = URLComponents(string: docsSite)
        site?.fragment = route.hasPrefix("/") ? route : "/" + route
        return site?.url ?? URL(fileURLWithPath: "/")
    }

    /// Shows the window at `slug`, making it the first time and bringing the same one forward after.
    func show(_ slug: String? = nil) {
        let window = self.window ?? makeWindow()
        self.window = window
        if slug != nil || webView.url == nil { webView.load(URLRequest(url: Self.address(slug))) }
        present(window)
    }

    @objc func openInBrowser(_ sender: Any?) {
        open(Self.docsURL(for: webView.url))
    }

    private func makeWindow() -> NSWindow {
        let window = NSWindow(contentRect: NSRect(origin: .zero, size: Self.size), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: true)
        window.title = "Margin Help"
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width: 640, height: 420)
        window.setAccessibilityIdentifier("MarginHelp")
        window.contentView = webView
        window.setContentSize(Self.size)
        let button = NSButton(title: "Open in Browser", target: self, action: #selector(openInBrowser(_:)))
        button.controlSize = .small
        button.setAccessibilityIdentifier("HelpOpenInBrowser")
        button.toolTip = "Open this page on the Margin docs site"
        let holder = NSView(frame: NSRect(x: 0, y: 0, width: button.fittingSize.width + 12, height: 28))
        button.translatesAutoresizingMaskIntoConstraints = false
        holder.addSubview(button)
        NSLayoutConstraint.activate([
            button.centerYAnchor.constraint(equalTo: holder.centerYAnchor),
            button.trailingAnchor.constraint(equalTo: holder.trailingAnchor, constant: -8),
        ])
        let accessory = NSTitlebarAccessoryViewController()
        accessory.layoutAttribute = .trailing
        accessory.view = holder
        window.addTitlebarAccessoryViewController(accessory)
        window.center()
        return window
    }

    /// The guide moves between its own pages by the hash. A link that leaves it opens in the
    /// default browser, and anything else, a note's path among them, goes nowhere.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        // A link that asks for a new window has no target frame, and it still leaves the guide.
        switch NavigationDecision.decide(action.request.url, isMainFrame: action.targetFrame?.isMainFrame ?? true, page: Self.page, noteExtensions: []) {
        case .allow:
            decisionHandler(.allow)
        case .openExternally(let url):
            decisionHandler(.cancel)
            open(url)
        case .cancel, .openNote:
            decisionHandler(.cancel)
        }
    }
}

private extension URL {
    var withoutFragment: URL {
        var parts = URLComponents(url: self, resolvingAgainstBaseURL: false)
        parts?.fragment = nil
        return parts?.url ?? self
    }
}
