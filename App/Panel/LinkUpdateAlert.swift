import AppKit

/// Asks, after a rename, whether to point the links to the old name at the new one. It states how
/// many links in how many notes would change before anything does.
@MainActor enum LinkUpdateAlert {
    struct Text: Equatable {
        let message: String
        let detail: String
        let update: String
        let keep: String
        /// A third button that changes nothing, for a question asked before anything has changed.
        var cancel: String?
    }

    static func text(_ renamed: AppModel.Renamed) -> Text {
        let title = { (id: NoteID) in ((id.relativePath as NSString).lastPathComponent as NSString).deletingPathExtension }
        let links = renamed.links == 1 ? "1 link" : "\(renamed.links) links"
        let notes = renamed.notes == 1 ? "1 note" : "\(renamed.notes) notes"
        let verb = renamed.links == 1 ? "points" : "point"
        return Text(message: "Update links to \"\(title(renamed.to))\"?", detail: "\(links) in \(notes) \(verb) to \"\(title(renamed.from))\".", update: "Update Links", keep: "Don't Update")
    }

    /// The question before a table's or a column's new name goes to other notes (M22.5).
    static func text(_ question: AppModel.SchemaRenameQuestion) -> Text {
        let shown = RenameSchemaName.shown
        let references = question.references == 1 ? "1 reference" : "\(question.references) references"
        let notes = question.notes == 1 ? "1 other note" : "\(question.notes) other notes"
        let verb = question.references == 1 ? "names" : "name"
        let clashing = question.clashes == 0 ? "" : question.clashes == 1
            ? " 1 other note already has a \(question.kind.rawValue) named \"\(shown(question.to))\" and stays as it is."
            : " \(question.clashes) other notes already have a \(question.kind.rawValue) named \"\(shown(question.to))\" and stay as they are."
        return Text(
            message: "Rename \"\(shown(question.from))\" to \"\(shown(question.to))\" in other notes?", detail: "\(references) in \(notes) \(verb) this \(question.kind.rawValue).\(clashing)",
            update: "Update References", keep: "Don't Update", cancel: "Cancel")
    }

    /// Shows the question as a sheet on `window` and answers true for Update Links.
    static func ask(_ renamed: AppModel.Renamed, over window: NSWindow) async -> Bool {
        await show(text(renamed), over: window) == .alertFirstButtonReturn
    }

    /// Shows the question as a sheet on `window`. Nothing has changed yet, so it can be cancelled.
    static func ask(_ question: AppModel.SchemaRenameQuestion, over window: NSWindow) async -> AppModel.SchemaRenameAnswer {
        answer(await show(text(question), over: window))
    }

    /// The sheet's buttons in the order they were added: update, keep, cancel.
    static func answer(_ response: NSApplication.ModalResponse) -> AppModel.SchemaRenameAnswer {
        switch response {
        case .alertFirstButtonReturn: .update
        case .alertSecondButtonReturn: .keep
        default: .cancel
        }
    }

    private static func show(_ text: Text, over window: NSWindow) async -> NSApplication.ModalResponse {
        let alert = NSAlert()
        alert.messageText = text.message
        alert.informativeText = text.detail
        alert.addButton(withTitle: text.update)
        alert.addButton(withTitle: text.keep)
        if let cancel = text.cancel { alert.addButton(withTitle: cancel) }
        return await withCheckedContinuation { answer in
            alert.beginSheetModal(for: window) { answer.resume(returning: $0) }
        }
    }
}
