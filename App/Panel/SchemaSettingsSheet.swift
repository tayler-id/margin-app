import AppKit

/// Open Schema Settings (M39.4): `.margin/schema.json` as plain text in a sheet over the panel,
/// saved by its Save button. The page reads the saved file and says what is wrong with a bad one.
@MainActor enum SchemaSettingsSheet {
    /// A monospaced plain text view in a scroll view. Smart quotes and dashes would break the JSON.
    static func editor(for text: String) -> (NSScrollView, NSTextView) {
        let scroll = NSTextView.scrollableTextView()
        scroll.frame = NSRect(x: 0, y: 0, width: 520, height: 320)
        scroll.borderType = .bezelBorder
        let view = (scroll.documentView as? NSTextView) ?? NSTextView()
        view.isRichText = false
        view.isAutomaticQuoteSubstitutionEnabled = false
        view.isAutomaticDashSubstitutionEnabled = false
        view.isAutomaticTextReplacementEnabled = false
        view.isAutomaticSpellingCorrectionEnabled = false
        view.isContinuousSpellCheckingEnabled = false
        view.allowsUndo = true
        view.font = .monospacedSystemFont(ofSize: 12, weight: .regular)
        view.textContainerInset = NSSize(width: 4, height: 6)
        view.string = text
        view.setAccessibilityIdentifier("SchemaSettingsText")
        view.setAccessibilityLabel("Schema settings")
        return (scroll, view)
    }

    /// The sheet with `text` in its editor, and Save and Cancel.
    static func alert(for text: String) -> (NSAlert, NSTextView) {
        let alert = NSAlert()
        alert.messageText = "Schema Settings"
        alert.informativeText = "naming sets the names Margin gives keys and indexes. groups holds your own column shortcuts, such as \"soft_delete\": [\"deleted_at timestamp\"], which +soft_delete then adds to a table. Margin uses the file when you click Save."
        alert.addButton(withTitle: "Save")
        alert.addButton(withTitle: "Cancel")
        let (scroll, view) = editor(for: text)
        alert.accessoryView = scroll
        alert.window.initialFirstResponder = view
        return (alert, view)
    }

    /// The edited text for Save, or nil for Cancel or Esc.
    static func ask(_ text: String, over window: NSWindow) async -> String? {
        let (alert, view) = alert(for: text)
        let response = await alert.answer(over: window)
        return response == .alertFirstButtonReturn ? view.string : nil
    }
}
