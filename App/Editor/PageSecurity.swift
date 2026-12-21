import Foundation

/// Maps margin-file:///<path> to a file under the notes root, so the preview can show images and
/// attachments, and refuses anything that leaves the root: `..`, percent-encoded `..`, and
/// symlinks that point outside.
enum NoteFileResource {
    static let scheme = "margin-file"

    static func resolve(_ url: URL, in root: URL) -> URL? {
        guard url.scheme == scheme, (url.host() ?? "").isEmpty else { return nil }
        let names = url.path(percentEncoded: false).split(separator: "/", omittingEmptySubsequences: true)
        guard !names.isEmpty, !names.contains(where: { $0 == ".." || $0 == "." }) else { return nil }
        let base = root.standardizedFileURL.resolvingSymlinksInPath().path
        let candidate = names.reduce(root) { $0.appendingPathComponent(String($1)) }.resolvingSymlinksInPath()
        guard candidate.path.hasPrefix(base + "/") else { return nil }
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: candidate.path, isDirectory: &isDirectory), !isDirectory.boolValue else { return nil }
        return candidate
    }
}

/// The editor page's Content-Security-Policy. index.html carries the widest form as a meta tag;
/// the header narrows it, and `https:` leaves img-src when remote images are off. `'wasm-unsafe-eval'`
/// lets the page compile the bundled tree-sitter grammars (M36.6) and runs no JavaScript from text.
/// WKWebView on macOS 26 compiles them without it, and Playwright's WebKit does not (M36.F4).
enum ContentSecurityPolicy {
    static func header(remoteImages: Bool) -> String {
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' margin-file: data:\(remoteImages ? " https:" : ""); media-src margin-file:; font-src 'self'; connect-src 'none'; frame-src margin-plugin: 'self'"
    }
}

/// The page an HTML block runs in (M38.2, D57), beside the editor page. Its own meta policy loads
/// nothing from the network, and this header sandboxes it, which a meta policy cannot, so a frame
/// that lost its sandbox attribute still has an opaque origin.
enum HTMLFrameShell {
    static let name = "html-frame.html"
    static let policy = "sandbox allow-scripts"
}

/// Which frames native takes a bridge message from. WebKit adds the handler to every frame in the
/// page's content world, so a frame inside the page, such as a plugin's, could post one too.
enum MessageSender {
    static func accepts(isMainFrame: Bool, scheme: String, host: String) -> Bool {
        isMainFrame && scheme == WebResource.scheme && host == WebResource.host
    }
}

/// What the editor page's web view does with a navigation: it stays on its page, anchors on it
/// included, hands web and mail links to the system and note links to Margin, and refuses the rest.
enum NavigationDecision: Equatable, Sendable {
    case allow
    case cancel
    case openExternally(URL)
    case openNote(String)

    static func decide(_ url: URL?, isMainFrame: Bool, page: URL, noteExtensions: Set<String> = ["md", "markdown"], plugins: Set<String> = []) -> NavigationDecision {
        guard let url else { return .cancel }
        // A frame inside the page may load a plugin's page alone, for a plugin that is on (M32.3), or
        // the shell an HTML block runs in (M38.2), whose links open through the page.
        guard isMainFrame else {
            if url.absoluteString == page.deletingLastPathComponent().appendingPathComponent(HTMLFrameShell.name).absoluteString { return .allow }
            let path = url.path(percentEncoded: false)
            return url.scheme == PluginResource.scheme && plugins.contains(url.host() ?? "") && (path.isEmpty || path == "/") ? .allow : .cancel
        }
        var withoutFragment = URLComponents(url: url, resolvingAgainstBaseURL: false)
        withoutFragment?.fragment = nil
        if withoutFragment?.url == page { return .allow }
        switch url.scheme?.lowercased() {
        case "http", "https", "mailto": return .openExternally(url)
        case WebResource.scheme where url.host() == WebResource.host:
            let path = url.path(percentEncoded: false)
            guard noteExtensions.contains((path as NSString).pathExtension.lowercased()) else { return .cancel }
            return .openNote(String(path.drop { $0 == "/" }))
        default: return .cancel
        }
    }
}
