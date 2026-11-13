import AppKit

/// Asks, after a rename, whether to point the links to the old name at the new one. It states how
/// many links in how many notes would change before anything does.
@MainActor enum LinkUpdateAlert {
    struct Text: Equatable {
        let message: String
        let detail: String
        let update: String
        let keep: String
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
        return Text(
            message: "Rename \"\(shown(question.from))\" to \"\(shown(question.to))\" in other notes?", detail: "\(references) in \(notes) \(verb) this \(question.kind.rawValue).",
            update: "Update References", keep: "Don't Update")
    }

    /// Shows the question as a sheet on `window` and answers true for Update Links.
    static func ask(_ renamed: AppModel.Renamed, over window: NSWindow) async -> Bool {
        await show(text(renamed), over: window)
    }

    /// Shows the question as a sheet on `window` and answers true for Update References.
    static func ask(_ question: AppModel.SchemaRenameQuestion, over window: NSWindow) async -> Bool {
        await show(text(question), over: window)
    }

    private static func show(_ text: Text, over window: NSWindow) async -> Bool {
        let alert = NSAlert()
        alert.messageText = text.message
        alert.informativeText = text.detail
        alert.addButton(withTitle: text.update)
        alert.addButton(withTitle: text.keep)
        return await withCheckedContinuation { answer in
            alert.beginSheetModal(for: window) { answer.resume(returning: $0 == .alertFirstButtonReturn) }
        }
    }
}
