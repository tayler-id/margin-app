import AppKit

/// Asks for a heading's new name, and states how many links point to it before anything changes
/// (M16.8).
@MainActor enum HeadingRenameSheet {
    struct Text: Equatable {
        let message: String
        let detail: String
        /// The buttons, the default first and Cancel last.
        let buttons: [String]
    }

    static func text(_ question: AppModel.HeadingQuestion) -> Text {
        guard question.links > 0 else {
            return Text(message: "Rename Heading", detail: "No links point to \"\(question.heading)\".", buttons: ["Rename", "Cancel"])
        }
        let links = question.links == 1 ? "1 link" : "\(question.links) links"
        let notes = question.notes == 1 ? "1 note" : "\(question.notes) notes"
        let verb = question.links == 1 ? "points" : "point"
        return Text(message: "Rename Heading", detail: "\(links) in \(notes) \(verb) to \"\(question.heading)\".", buttons: ["Rename and Update Links", "Rename Only", "Cancel"])
    }

    /// Shows the question as a sheet on `window`, with the heading in a field to edit. Nil for
    /// Cancel or Esc.
    static func ask(_ question: AppModel.HeadingQuestion, over window: NSWindow) async -> AppModel.HeadingAnswer? {
        let text = text(question)
        let alert = NSAlert()
        alert.messageText = text.message
        alert.informativeText = text.detail
        text.buttons.forEach { alert.addButton(withTitle: $0) }
        let field = NSTextField(string: question.heading)
        field.frame = NSRect(x: 0, y: 0, width: 300, height: 24)
        field.setAccessibilityIdentifier("HeadingName")
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        let response = await withCheckedContinuation { answer in
            alert.beginSheetModal(for: window) { answer.resume(returning: $0) }
        }
        switch response {
        case .alertFirstButtonReturn: return AppModel.HeadingAnswer(name: field.stringValue, updateLinks: question.links > 0)
        case .alertSecondButtonReturn where question.links > 0: return AppModel.HeadingAnswer(name: field.stringValue, updateLinks: false)
        default: return nil
        }
    }
}
