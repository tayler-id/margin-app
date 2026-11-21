import AppKit
import Speech
import UniformTypeIdentifiers

/// Transcribe Audio…'s open panel (M41.8): one recording, and a Language menu of the languages this
/// Mac can transcribe, with the Mac's own chosen first, as SPEC's "Text from audio" gives.
@MainActor final class AudioPanel: NSObject {
    private let open = NSOpenPanel()
    private let language = NSPopUpButton(frame: .zero, pullsDown: false)
    private let locales: [Locale]

    private init(locales: [Locale], chosen: Int) {
        self.locales = locales
        super.init()
        open.allowedContentTypes = AudioTranscript.kinds.sorted().compactMap { UTType(filenameExtension: $0) }
        open.allowsMultipleSelection = false
        open.canChooseDirectories = false
        open.prompt = "Transcribe"
        open.message = "The recording is copied into the attachments folder and linked at the caret, and its text lands below the link on this Mac."
        language.addItems(withTitles: locales.map { Locale.current.localizedString(forIdentifier: $0.identifier) ?? $0.identifier })
        language.selectItem(at: chosen)
        let row = NSStackView(views: [NSTextField(labelWithString: "Language:"), language])
        row.edgeInsets = NSEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
        open.accessoryView = row
        open.isAccessoryViewDisclosed = true
    }

    /// The recording and the language the user chose, or nil when they cancelled.
    static func ask(over window: NSWindow) async -> (url: URL, locale: Locale)? {
        let supported = await SpeechTranscriber.supportedLocales.sorted { (Locale.current.localizedString(forIdentifier: $0.identifier) ?? "") < (Locale.current.localizedString(forIdentifier: $1.identifier) ?? "") }
        let mac = await SpeechTranscriber.supportedLocale(equivalentTo: Locale.current)
        let chosen = mac.flatMap { mac in supported.firstIndex { $0.identifier(.bcp47) == mac.identifier(.bcp47) } } ?? 0
        let panel = AudioPanel(locales: supported, chosen: chosen)
        guard await panel.open.beginSheetModal(for: window) == .OK, let url = panel.open.url, panel.locales.indices.contains(panel.language.indexOfSelectedItem) else { return nil }
        return (url, panel.locales[panel.language.indexOfSelectedItem])
    }
}
