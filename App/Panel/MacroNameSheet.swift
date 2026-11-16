import AppKit

/// Asks the name for the commands Record Macro kept (M32.6), as Rename Heading asks a heading's.
@MainActor enum MacroNameSheet {
    static func detail(_ count: Int) -> String {
        count == 1 ? "It runs 1 command." : "It runs \(count) commands."
    }

    /// Shows the question as a sheet on `window`, with an empty field for the name. Nil for Cancel or Esc.
    static func ask(_ count: Int, over window: NSWindow) async -> String? {
        let alert = NSAlert()
        alert.messageText = "Save Macro"
        alert.informativeText = detail(count)
        alert.addButton(withTitle: "Save")
        alert.addButton(withTitle: "Cancel")
        let field = NSTextField(string: "")
        field.placeholderString = "Name"
        field.frame = NSRect(x: 0, y: 0, width: 300, height: 24)
        field.setAccessibilityIdentifier("MacroName")
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        let response = await withCheckedContinuation { answer in
            alert.beginSheetModal(for: window) { answer.resume(returning: $0) }
        }
        return response == .alertFirstButtonReturn ? field.stringValue : nil
    }
}
