import AppKit
import UniformTypeIdentifiers

/// The save panel for Export Diagram…, with a format menu that switches between SVG and PNG (M24.14).
@MainActor final class DiagramPanel: NSObject {
    private let save = NSSavePanel()
    private let format = NSPopUpButton(frame: .zero, pullsDown: false)
    private let name: String

    private init(name: String) {
        self.name = name
        super.init()
        format.addItems(withTitles: DiagramFormat.allCases.map(\.title))
        format.target = self
        format.action = #selector(formatChanged)
        let label = NSTextField(labelWithString: "Format:")
        let row = NSStackView(views: [label, format])
        row.edgeInsets = NSEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
        save.accessoryView = row
        save.canCreateDirectories = true
        formatChanged()
    }

    private var chosen: DiagramFormat { DiagramFormat.allCases[max(format.indexOfSelectedItem, 0)] }

    @objc private func formatChanged() {
        save.allowedContentTypes = [chosen.type]
        save.nameFieldStringValue = chosen.fileName(for: name)
    }

    /// Where the user chose to save the diagram and in which format, or nil when they cancelled.
    static func ask(name: String, over window: NSWindow) async -> (url: URL, format: DiagramFormat)? {
        let panel = DiagramPanel(name: name)
        let response = await panel.save.beginSheetModal(for: window)
        guard response == .OK, let url = panel.save.url else { return nil }
        return (url, panel.chosen)
    }
}
