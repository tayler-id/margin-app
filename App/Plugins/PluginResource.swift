import Foundation
import WebKit

/// What native serves at margin-plugin://<name>/ (M32.3): a frame's page for a plugin that is on,
/// the API shim, and the plugin's own scripts, every one under a policy that sandboxes the frame.
enum PluginResource {
    static let scheme = "margin-plugin"

    enum Answer: Equatable, Sendable {
        case page(name: String, main: String)
        case api
        case file(URL)
        case refused
    }

    static func answer(_ url: URL, in notesRoot: URL, on: Set<String>, icloud: ICloudFile = .system) -> Answer {
        guard url.scheme == scheme, let name = url.host(), on.contains(name) else { return .refused }
        let folder = notesRoot.appendingPathComponent(".margin/plugins/\(name)", isDirectory: true)
        let listing = PluginFolder.read(folder, icloud: icloud)
        guard listing.problem == nil, let manifest = listing.manifest else { return .refused }
        let path = url.path(percentEncoded: false)
        if path.isEmpty || path == "/" { return .page(name: name, main: manifest.main) }
        if path == "/.margin/api.js" { return .api }
        let names = path.split(separator: "/", omittingEmptySubsequences: true)
        // A hidden part covers `.` and `..` too, and keeps `.margin/` the shim's alone.
        guard !names.isEmpty, !names.contains(where: { $0.hasPrefix(".") }), names.last?.hasSuffix(".js") == true else { return .refused }
        let base = folder.resolvingSymlinksInPath()
        let candidate = names.reduce(base) { $0.appendingPathComponent(String($1)) }.resolvingSymlinksInPath()
        var isDirectory: ObjCBool = false
        guard candidate.path.hasPrefix(base.path + "/"), FileManager.default.fileExists(atPath: candidate.path, isDirectory: &isDirectory), !isDirectory.boolValue else { return .refused }
        // The handler reads the file on the main actor, so one still in iCloud is refused until it is here.
        guard icloud.isHere(candidate) else { return .refused }
        return .file(candidate)
    }

    /// The frame's page, which loads the shim and then the plugin's main file as a module.
    static func page(name: String, main: String) -> String {
        let script = main.split(separator: "/").map { $0.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? String($0) }.joined(separator: "/")
        // The shim starts the main file in a worker, so a plugin that never returns stops only its own thread (M32.F3).
        return #"<!doctype html><meta charset="utf-8"><script src="margin-plugin://\#(name)/.margin/api.js" data-main="margin-plugin://\#(name)/\#(script)"></script>"# + "\n"
    }

    /// The sandbox gives the frame an opaque origin with no storage and no reach into the page, even
    /// when the page leaves out its own sandbox attribute, and `default-src 'none'` leaves it no
    /// network, images or styles.
    static func policy(for name: String) -> String {
        "sandbox allow-scripts; default-src 'none'; script-src margin-plugin://\(name); worker-src blob:"
    }
}

/// Serves margin-plugin://<name>/ through PluginResource.
final class PluginSchemeHandler: NSObject, WKURLSchemeHandler {
    private let web: URL
    private let root: @MainActor () -> URL?
    private let on: @MainActor () -> Set<String>

    init(web: URL, root: @escaping @MainActor () -> URL?, on: @escaping @MainActor () -> Set<String>) {
        self.web = web
        self.root = root
        self.on = on
    }

    @MainActor func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, let notes = root(), let name = url.host() else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        let body: Data?
        let type: String
        switch PluginResource.answer(url, in: notes, on: on()) {
        case .page(let plugin, let main):
            body = Data(PluginResource.page(name: plugin, main: main).utf8)
            type = "text/html"
        case .api:
            body = try? Data(contentsOf: web.appendingPathComponent("plugin-api.js"))
            type = "text/javascript"
        case .file(let file):
            body = try? Data(contentsOf: file)
            type = "text/javascript"
        case .refused:
            body = nil
            type = ""
        }
        // A module script from a frame with an opaque origin is fetched under CORS.
        guard let body, let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": type, "Content-Length": String(body.count), "Content-Security-Policy": PluginResource.policy(for: name), "Access-Control-Allow-Origin": "*",
        ]) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(response)
        task.didReceive(body)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}
