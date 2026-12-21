import Foundation

/// The text a merge writes (M24.181): the target's text, a blank line, and the merged note's text
/// with its relative links and images written from the target's folder.
enum NoteMerge {
    /// `source` after `target`, with one blank line between them and a newline at the end.
    static func joined(_ target: String, _ source: String) -> String {
        let head = String(target.reversed().drop { $0.isWhitespace }.reversed())
        let tail = source.hasSuffix("\n") ? source : source + "\n"
        return head.isEmpty ? tail : head + "\n\n" + tail
    }

    /// The relative path from `folder` to the file at `path`, both from the notes folder's top.
    static func relative(from folder: String, to path: String) -> String {
        let from = folder.split(separator: "/").map(String.init)
        let to = path.split(separator: "/").map(String.init)
        var shared = 0
        while shared < min(from.count, to.count), from[shared] == to[shared] { shared += 1 }
        return (Array(repeating: "..", count: from.count - shared) + to[shared...]).joined(separator: "/")
    }

    /// `text`, written in `from`, with each relative Markdown link and image destination written
    /// from `to` instead. Web and mail links, fragments, paths from the disk's root, and paths
    /// that climb out of the notes folder stay as written, and so does anything in code.
    static func rebase(_ text: String, from: String, to: String) -> String {
        guard from != to else { return text }
        let chars = Array(text)
        let code = LinkRewrite.codeMask(chars)
        var output = ""
        var i = 0
        while i < chars.count {
            if !code[i], chars[i] == "]", i + 1 < chars.count, chars[i + 1] == "(", let destination = LinkRewrite.destination(chars, from: i + 2),
               let moved = moved(destination.href, from: from, to: to, encoded: !destination.angled) {
                output += "](" + (destination.angled ? "<\(moved)>" : moved)
                i = destination.end
                continue
            }
            output.append(chars[i])
            i += 1
        }
        return output
    }

    /// `href` written from `to` instead of `from`, or nil when it stays as written. An angled
    /// destination is written as it reads, and any other is percent-encoded.
    private static func moved(_ href: String, from: String, to: String, encoded: Bool) -> String? {
        if href.hasPrefix("/") { return nil }
        if let colon = href.firstIndex(of: ":"), !href[..<colon].contains("/") { return nil }
        let end = href.firstIndex { $0 == "#" || $0 == "?" } ?? href.endIndex
        guard let path = encoded ? String(href[..<end]).removingPercentEncoding : String(href[..<end]), !path.isEmpty else { return nil }
        var names = from.split(separator: "/").map(String.init)
        for name in path.split(separator: "/", omittingEmptySubsequences: true) {
            switch name {
            case ".": continue
            case "..": if names.popLast() == nil { return nil }
            default: names.append(String(name))
            }
        }
        let written = relative(from: to, to: names.joined(separator: "/"))
        return (encoded ? encode(written) : written) + href[end...]
    }

    /// A relative path with each name percent-encoded as a link destination keeps it.
    static func encode(_ path: String) -> String {
        path.split(separator: "/", omittingEmptySubsequences: false)
            .map { $0.addingPercentEncoding(withAllowedCharacters: LinkRewrite.destinationAllowed) ?? String($0) }
            .joined(separator: "/")
    }
}
