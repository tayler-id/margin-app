import AppKit
import OSLog
import WebKit

private let log = Logger(subsystem: "com.tayler.margin", category: "editor")

/// Serves the bundled editor page from margin-app://app/ so nothing loads from the network.
final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root: URL

    init(root: URL) {
        self.root = root
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, let file = WebResource.resolve(url, in: root), let data = try? Data(contentsOf: file) else {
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

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}

/// How AppModel talks to the editor page, so tests can stand in for the web view.
@MainActor protocol EditorChannel: AnyObject {
    @discardableResult
    func send(_ message: NativeToWeb) async throws -> Any?
}

/// Accessibility exposes the loaded bundle hash here, so the e2e suite can compare it with
/// App/Resources/Web/bundle-hash.txt and fail on a stale bundle.
final class EditorContainerView: NSView {
    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .group }
}

/// Owns the one WKWebView, created and loaded at launch and never torn down, because a cold
/// load takes 160 to 220 ms on this Mac.
@MainActor final class EditorHost: NSObject, WKScriptMessageHandlerWithReply, EditorChannel {
    let container = EditorContainerView()
    let webView: WKWebView
    private(set) var loadedBundleHash: String?
    private var readyWaiters: [CheckedContinuation<Void, Never>] = []
    /// Called for every save message the page posts. What it returns is the page's reply.
    var onSave: ((Save) async -> SaveResult)?

    init(webRoot: URL) {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(AppSchemeHandler(root: webRoot), forURLScheme: WebResource.scheme)
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        configuration.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "margin")
        webView.setValue(false, forKey: "drawsBackground")
        webView.translatesAutoresizingMaskIntoConstraints = false
        container.setAccessibilityIdentifier("EditorHost")
        container.addSubview(webView)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: container.topAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
        ])
        var page = URLComponents()
        page.scheme = WebResource.scheme
        page.host = WebResource.host
        page.path = "/index.html"
        if let url = page.url { webView.load(URLRequest(url: url)) }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        await receive(message.body)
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
                container.setAccessibilityValue(ready.bundleHash)
                log.notice("ready bundleHash=\(ready.bundleHash, privacy: .public)")
                readyWaiters.forEach { $0.resume() }
                readyWaiters.removeAll()
            case .save(let save):
                let result = await onSave?(save) ?? SaveResult(outcome: .failed, reason: "Margin is not ready to save yet.")
                return (try JSONSerialization.jsonObject(with: JSONEncoder().encode(result)), nil)
            case .openLink, .openWikiLink, .pasteImage, .perf:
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
