import Foundation

/// The ids the preview gives a note's headings, as headingAnchors in web/src/flavors/rules.ts makes
/// them. web/src/flavors/heading-ids-fixtures.json holds the cases both sides are tested against.
enum HeadingID {
    /// GitHub's slug: lowercase, with only letters, marks, numbers, connectors, spaces and hyphens,
    /// spaces to hyphens.
    static func slug(_ heading: String) -> String {
        let kept: Set<Unicode.GeneralCategory> = [
            .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
            .nonspacingMark, .spacingMark, .enclosingMark, .decimalNumber, .letterNumber, .otherNumber, .connectorPunctuation,
        ]
        let scalars = heading.lowercased().unicodeScalars.filter { kept.contains($0.properties.generalCategory) || $0 == " " || $0 == "-" }
        return String(String.UnicodeScalarView(scalars)).replacingOccurrences(of: " ", with: "-")
    }

    /// One id for each heading, in the note's order: its slug, with `-1` and on when an earlier
    /// heading holds it, and none for a heading whose slug is empty.
    static func ids(of headings: [String]) -> [String] {
        var used: Set<String> = []
        return headings.map { heading in
            let base = slug(heading)
            guard !base.isEmpty else { return "" }
            var id = base
            var number = 1
            while used.contains(id) {
                id = "\(base)-\(number)"
                number += 1
            }
            used.insert(id)
            return id
        }
    }
}
