import Foundation

/// A notes folder's own themes (M24.371): each `.css` file in `.margin/themes/`.
enum OwnThemes {
    static let folder = ".margin/themes"

    static func names(in notes: URL?) -> [String] {
        guard let notes else { return [] }
        let files = (try? FileManager.default.contentsOfDirectory(atPath: notes.appendingPathComponent(folder).path)) ?? []
        return files
            .filter { $0.hasSuffix(".css") && !$0.hasPrefix(".") }
            .map { String($0.dropLast(4)) }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
    }

    /// The theme's CSS, or none when the name is not one file in the themes folder or the file
    /// cannot be read. A file past the snippets limit is not read either.
    static func css(named name: String, in notes: URL?) -> String {
        guard let notes, !name.isEmpty, !name.hasPrefix("."), !name.contains("/") else { return "" }
        let url = notes.appendingPathComponent(folder).appendingPathComponent(name + ".css")
        return NoteSnippets.readFile(url).text ?? ""
    }

    static func touched(_ paths: [String]) -> Bool {
        paths.contains { $0.contains("/\(folder)/") || $0.hasSuffix("/\(folder)") }
    }
}
