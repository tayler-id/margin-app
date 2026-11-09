import AppKit
import UniformTypeIdentifiers

/// The save panel for Export…, with a format menu that switches the file between HTML, PDF and plain text.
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

    @objc private func formatChanged() {
        let chosen = ExportFormat.allCases[max(format.indexOfSelectedItem, 0)]
        save.allowedContentTypes = [chosen.type]
        save.nameFieldStringValue = "\(title).\(chosen.fileExtension)"
    }

    /// The file the user chose, or nil when they cancelled.
    static func ask(title: String, over window: NSWindow) async -> URL? {
        let panel = ExportPanel(title: title)
        let response = await panel.save.beginSheetModal(for: window)
        return response == .OK ? panel.save.url : nil
    }
}

/// Export…'s formats, in the menu's order. Plain text carries the note with its answers (M14.16).
enum ExportFormat: CaseIterable {
    case html, pdf, plainText

    var title: String {
        switch self {
        case .html: "HTML"
        case .pdf: "PDF"
        case .plainText: "Plain Text"
        }
    }

    var type: UTType {
        switch self {
        case .html: .html
        case .pdf: .pdf
        case .plainText: .plainText
        }
    }

    var fileExtension: String {
        switch self {
        case .html: "html"
        case .pdf: "pdf"
        case .plainText: "txt"
        }
    }

    /// The format a chosen file's extension names, HTML for any other.
    static func of(_ url: URL) -> ExportFormat {
        allCases.first { $0.fileExtension == url.pathExtension.lowercased() } ?? .html
    }
}
