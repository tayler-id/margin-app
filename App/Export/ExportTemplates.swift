import Foundation

/// Export templates (M24.332): CSS that Margin adds after the export's own styles.
enum ExportTemplates {
    static let standard = "Standard"
    static let folder = ".margin/export"

    /// A serif face at 16 pixels with a line height of 1.6, on pages with 54-point margins.
    static let serif = """
    .preview { --text-size: 16px; font-family: "Iowan Old Style", Charter, Georgia, serif; font-size: 16px; line-height: 1.6; }
    @page { margin: 54pt; }

    """

    /// Standard and Serif, then each `.css` file in the notes folder's `.margin/export/` by its
    /// name. A file named for a built-in template is passed over.
    static func names(in notes: URL?) -> [String] {
        let shipped = [standard, "Serif"]
        guard let notes, let files = try? FileManager.default.contentsOfDirectory(atPath: notes.appendingPathComponent(folder).path) else { return shipped }
        let own = files.filter { ($0 as NSString).pathExtension.lowercased() == "css" && !$0.hasPrefix(".") }
            .map { ($0 as NSString).deletingPathExtension }
            .filter { !shipped.contains($0) }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        return shipped + own
    }

    /// The CSS the template `name` adds: none for Standard or a name no template has.
    static func css(named name: String, in notes: URL?) -> String {
        if name == "Serif" { return serif }
        guard name != standard, !name.isEmpty, !name.contains("/"), !name.hasPrefix("."), let notes else { return "" }
        return (try? String(contentsOf: notes.appendingPathComponent(folder).appendingPathComponent("\(name).css"), encoding: .utf8)) ?? ""
    }

    /// The margin a template's `@page { margin: … }` sets in pt, px, in, mm or cm, held to 36 to
    /// 108 points so the header and footer fit inside it and the text keeps most of the page.
    static func margin(of css: String) -> CGFloat {
        guard let found = css.firstMatch(of: /@page\s*\{[^}]*?\bmargin\s*:\s*([0-9]*\.?[0-9]+)\s*(pt|px|in|mm|cm)\b/), let value = Double(found.output.1) else { return PDFPages.margin }
        let points = switch found.output.2 {
        case "px": value * 0.75
        case "in": value * 72
        case "mm": value * 72 / 25.4
        case "cm": value * 72 / 2.54
        default: value
        }
        return min(max(CGFloat(points), 36), 108)
    }
}
