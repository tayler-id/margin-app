import Foundation
import UniformTypeIdentifiers

/// Maps margin-app://app/<path> to a file inside the bundled web root, and refuses anything
/// that would leave it: `..`, percent-encoded `..`, and symlinks that point outside.
enum WebResource {
    static let scheme = "margin-app"
    static let host = "app"

    static func resolve(_ url: URL, in root: URL) -> URL? {
        guard url.scheme == scheme, url.host() == host else { return nil }
        var relative = url.path(percentEncoded: false)
        while relative.hasPrefix("/") { relative.removeFirst() }
        if relative.isEmpty { relative = "index.html" }
        let base = root.standardizedFileURL.resolvingSymlinksInPath().path
        let candidate = root.appendingPathComponent(relative).standardizedFileURL.resolvingSymlinksInPath()
        guard candidate.path.hasPrefix(base + "/") else { return nil }
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: candidate.path, isDirectory: &isDirectory), !isDirectory.boolValue else { return nil }
        return candidate
    }

    static func mimeType(for file: URL) -> String {
        switch file.pathExtension {
        case "html": "text/html; charset=utf-8"
        case "js": "text/javascript; charset=utf-8"
        case "css": "text/css; charset=utf-8"
        case "json": "application/json"
        case "txt": "text/plain; charset=utf-8"
        default: UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        }
    }
}
