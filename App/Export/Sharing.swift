import AppKit

/// What Share… sends (D16): the note rendered as rich text, so Mail and Messages show it formatted
/// with its answers and images, and the note's Markdown file, which AirDrop sends.
@MainActor enum ShareItem {
    case renderedNote(NSAttributedString)
    case markdownFile(URL)

    /// The object the share picker takes.
    var object: Any {
        switch self {
        case .renderedNote(let text): text
        case .markdownFile(let url): url as NSURL
        }
    }
}

@MainActor enum Sharing {
    /// The rendered note's HTML as rich text, as ⌥⌘C and Share both read it.
    static func attributed(html: String) -> NSAttributedString? {
        let options: [NSAttributedString.DocumentReadingOptionKey: Any] = [.documentType: NSAttributedString.DocumentType.html, .characterEncoding: String.Encoding.utf8.rawValue]
        return try? NSAttributedString(data: Data(html.utf8), options: options, documentAttributes: nil)
    }

    static func items(html: String, file: URL) -> [ShareItem] {
        (attributed(html: html).map { [.renderedNote($0)] } ?? []) + [.markdownFile(file)]
    }
}

/// Shows the share picker. Tests pass one that keeps the items.
@MainActor protocol SharePicking {
    func show(_ items: [Any], relativeTo rect: NSRect, of view: NSView)
}

@MainActor struct SystemSharePicker: SharePicking {
    func show(_ items: [Any], relativeTo rect: NSRect, of view: NSView) {
        NSSharingServicePicker(items: items).show(relativeTo: rect, of: view, preferredEdge: .minY)
    }
}

/// Share…: the open note's items in the picker, under `view`.
@MainActor struct ShareAction {
    let model: AppModel
    let picker: any SharePicking

    func run(over view: NSView) async throws {
        let items = try await model.shareItems()
        picker.show(items.map(\.object), relativeTo: view.bounds, of: view)
    }
}
