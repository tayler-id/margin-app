import AppKit
import UniformTypeIdentifiers

/// The open panel for Import… (M24.10): the kinds of document Margin reads, any number at once.
@MainActor enum ImportPanel {
    /// The files the user chose, or none when they cancelled.
    static func ask(over window: NSWindow) async -> [URL] {
        let open = NSOpenPanel()
        open.allowedContentTypes = (DocumentImporter.extensions + DocumentImporter.collections).compactMap { UTType(filenameExtension: $0) }
        open.allowsMultipleSelection = true
        open.canChooseDirectories = true
        open.prompt = "Import"
        open.message = "A document becomes a note, with a copy kept in the attachments folder. A folder or a zip of notes becomes a folder."
        return await open.beginSheetModal(for: window) == .OK ? open.urls : []
    }
}
