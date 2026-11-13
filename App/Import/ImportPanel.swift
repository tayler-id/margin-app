import AppKit
import UniformTypeIdentifiers

/// The open panel for Import… (M24.10): the kinds of document Margin reads, any number at once.
@MainActor enum ImportPanel {
    /// The files the user chose, or none when they cancelled.
    static func ask(over window: NSWindow) async -> [URL] {
        let open = NSOpenPanel()
        open.allowedContentTypes = DocumentImporter.extensions.compactMap { UTType(filenameExtension: $0) }
        open.allowsMultipleSelection = true
        open.canChooseDirectories = false
        open.prompt = "Import"
        open.message = "Each file becomes a note. A copy of the file is kept in the attachments folder."
        return await open.beginSheetModal(for: window) == .OK ? open.urls : []
    }
}
