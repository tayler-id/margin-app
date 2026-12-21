import AppKit
import UniformTypeIdentifiers

/// The open panel for Insert Image… (M24.58): one image of a kind the attachments folder takes.
@MainActor enum ImagePanel {
    /// The image the user chose, or nil when they cancelled.
    static func ask(over window: NSWindow) async -> URL? {
        let open = NSOpenPanel()
        open.allowedContentTypes = AppModel.imageKinds.keys.sorted().compactMap { UTType(filenameExtension: $0) }
        open.allowsMultipleSelection = false
        open.canChooseDirectories = false
        open.prompt = "Insert"
        open.message = "The image is copied into the attachments folder, and its link goes in at the caret."
        return await open.beginSheetModal(for: window) == .OK ? open.url : nil
    }
}
