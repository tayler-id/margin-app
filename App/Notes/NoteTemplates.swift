import Foundation

/// The user's templates (M18.3): the `.md` files in `<notes root>/.margin/templates/`. The slash
/// menu lists them after the built-in ones, and one named like a built-in template replaces it.
enum NoteTemplates {
    static let folder = ".margin/templates"

    /// Each file's name without `.md` and its text, in the order Finder lists them. A hidden file,
    /// a folder, a file over 1 MB and a file that is not UTF-8 text are left out.
    static func read(root: URL) -> [TemplateRow] {
        let folder = root.appendingPathComponent(folder)
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return [] }
        return names
            .filter { !$0.hasPrefix(".") && ($0 as NSString).pathExtension.lowercased() == "md" }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
            .compactMap { name in
                let file = folder.appendingPathComponent(name)
                // Reading a folder fails too, so one named like a note is left out here.
                guard !NoteSnippets.tooLarge(file), let text = try? String(contentsOf: file, encoding: .utf8) else { return nil }
                return TemplateRow(name: (name as NSString).deletingPathExtension, text: text)
            }
    }
}
