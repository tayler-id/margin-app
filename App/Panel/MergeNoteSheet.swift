import AppKit

/// Asks before the open note merges into another, naming both notes and the notes whose links
/// point at the open note (M24.181). Five notes are named, and the rest are counted.
@MainActor enum MergeNoteSheet {
    struct Text: Equatable {
        let message: String
        let detail: String
        /// The buttons, the default first and Cancel last.
        let buttons: [String]
    }

    static func text(_ question: AppModel.MergeQuestion) -> Text {
        let message = "Merge \(question.source) into \(question.target)"
        let goes = "\(question.source)'s text goes at the end of \(question.target), and \(question.source) moves to the Trash."
        guard question.links > 0 else {
            return Text(message: message, detail: "\(goes) No links point at \(question.source).", buttons: ["Merge", "Cancel"])
        }
        let counted = LinkCountWords.counted(question.notes)
        return Text(message: message, detail: "\(goes) \(counted) at \(question.source) and will point at \(question.target): \(LinkCountWords.listed(question.notes)).", buttons: ["Merge", "Cancel"])
    }

    /// Shows the question as a sheet on `window`. True for Merge.
    static func ask(_ question: AppModel.MergeQuestion, over window: NSWindow) async -> Bool {
        let text = text(question)
        let alert = NSAlert()
        alert.messageText = text.message
        alert.informativeText = text.detail
        text.buttons.forEach { alert.addButton(withTitle: $0) }
        let response = await withCheckedContinuation { answer in
            alert.beginSheetModal(for: window) { answer.resume(returning: $0) }
        }
        return answer(response)
    }

    /// Whether the button the user clicked is Merge, the first. Cancel and Esc are not.
    static func answer(_ response: NSApplication.ModalResponse) -> Bool {
        response == .alertFirstButtonReturn
    }
}
