import AppKit
import UniformTypeIdentifiers

/// The save panel for Export…, with a format menu that switches the file between HTML and PDF.
@MainActor final class ExportPanel: NSObject {
    private let save = NSSavePanel()
    private let format = NSPopUpButton(frame: .zero, pullsDown: false)
    private let title: String

    private init(title: String) {
        self.title = title
        super.init()
        format.addItems(withTitles: ["HTML", "PDF"])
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
        let pdf = format.indexOfSelectedItem == 1
        save.allowedContentTypes = [pdf ? .pdf : .html]
        save.nameFieldStringValue = "\(title).\(pdf ? "pdf" : "html")"
    }

    /// The file the user chose, or nil when they cancelled.
    static func ask(title: String, over window: NSWindow) async -> URL? {
        let panel = ExportPanel(title: title)
        let response = await panel.save.beginSheetModal(for: window)
        return response == .OK ? panel.save.url : nil
    }
}
