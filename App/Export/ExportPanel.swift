import AppKit
import UniformTypeIdentifiers

/// The save panel for Export…, with a format menu that switches between HTML, PDF, plain text and a
/// Markdown folder.
@MainActor final class ExportPanel: NSObject {
    private let save = NSSavePanel()
    private let format = NSPopUpButton(frame: .zero, pullsDown: false)
    private let title: String

    private init(title: String) {
        self.title = title
        super.init()
        format.addItems(withTitles: ExportFormat.allCases.map(\.title))
        format.target = self
        format.action = #selector(formatChanged)
        let label = NSTextField(labelWithString: "Format:")
        let row = NSStackView(views: [label, format])
        row.edgeInsets = NSEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
        save.accessoryView = row
        save.canCreateDirectories = true
        formatChanged()
    }

    private var chosen: ExportFormat { ExportFormat.allCases[max(format.indexOfSelectedItem, 0)] }

    @objc private func formatChanged() {
        save.allowedContentTypes = chosen.type.map { [$0] } ?? []
        save.nameFieldStringValue = chosen.fileName(for: title)
    }

    /// Where the user chose to export and in which format, or nil when they cancelled.
    static func ask(title: String, over window: NSWindow) async -> (url: URL, format: ExportFormat)? {
        let panel = ExportPanel(title: title)
        let response = await panel.save.beginSheetModal(for: window)
        guard response == .OK, let url = panel.save.url else { return nil }
        return (url, panel.chosen)
    }
}

/// Export…'s formats, in the menu's order. Plain text carries the note with its answers (M14.16),
/// and Markdown writes a folder with the note and its images (M15.3).
enum ExportFormat: CaseIterable {
    case html, pdf, plainText, markdown

    var title: String {
        switch self {
        case .html: "HTML"
        case .pdf: "PDF"
        case .plainText: "Plain Text"
        case .markdown: "Markdown"
        }
    }

    /// The file type the save panel holds the name to, none for a folder.
    var type: UTType? {
        switch self {
        case .html: .html
        case .pdf: .pdf
        case .plainText: .plainText
        case .markdown: nil
        }
    }

    /// The name the save panel offers for a note titled `title`.
    func fileName(for title: String) -> String {
        switch self {
        case .html: "\(title).html"
        case .pdf: "\(title).pdf"
        case .plainText: "\(title).txt"
        case .markdown: title
        }
    }
}
