import Foundation

/// What a chat sends for an `@` folder, and what Search Harder runs (M50.10). Pure, so each choice
/// is a row of a table.
enum ChatRouter {
    enum Folder: Equatable { case whole, searched }
    enum Harder: Equatable { case read, widen }

    /// The sentence Chat's instructions ask for when the notes given do not hold the answer.
    static let notFound = "The notes given do not say."

    /// A folder goes whole, and Claude reads it from its cache in the turn's later rounds, when its
    /// words fit the provider's room; otherwise each question searches it for that room.
    static func folder(words: Int, room: Int) -> Folder {
        words <= room ? .whole : .searched
    }

    /// A model that takes tools reads the notes itself; any other gets the next passages.
    static func harder(takesTools: Bool) -> Harder {
        takesTools ? .read : .widen
    }

    static func missed(_ answer: String) -> Bool {
        answer.range(of: notFound.dropLast(), options: .caseInsensitive) != nil
    }
}
