import AppKit

/// Asks before a section moves to its own note, naming the note and the links that point into the
/// section (M24.18). Five notes are named, and the rest are counted.
@MainActor enum MoveSectionSheet {
    struct Text: Equatable {
        let message: String
        let detail: String
        /// The buttons, the default first and Cancel last.
        let buttons: [String]
    }

    static func text(_ question: AppModel.SectionMoveQuestion) -> Text {
        let moves = "\"\(question.heading)\" and what is under it move to \(question.note)."
        guard question.links > 0 else {
            return Text(message: "Move Section to New Note", detail: "\(moves) No links point into it.", buttons: ["Move", "Cancel"])
        }
        let counted = LinkCountWords.counted(question.notes)
        return Text(message: "Move Section to New Note", detail: "\(moves) \(counted) into it: \(LinkCountWords.listed(question.notes)).", buttons: ["Move and Update Links", "Move Only", "Cancel"])
    }

    /// Shows the question as a sheet on `window`. Nil for Cancel or Esc.
    static func ask(_ question: AppModel.SectionMoveQuestion, over window: NSWindow) async -> AppModel.SectionMoveAnswer? {
        let text = text(question)
        let alert = NSAlert()
        alert.messageText = text.message
        alert.informativeText = text.detail
        text.buttons.forEach { alert.addButton(withTitle: $0) }
        let response = await withCheckedContinuation { answer in
            alert.beginSheetModal(for: window) { answer.resume(returning: $0) }
        }
        return answer(response, to: question)
    }

    /// What the button the user clicked means. With no link, Move is the first button and Cancel the second.
    static func answer(_ response: NSApplication.ModalResponse, to question: AppModel.SectionMoveQuestion) -> AppModel.SectionMoveAnswer? {
        switch response {
        case .alertFirstButtonReturn: question.links > 0 ? .moveAndUpdate : .moveOnly
        case .alertSecondButtonReturn where question.links > 0: .moveOnly
        default: nil
        }
    }
}
