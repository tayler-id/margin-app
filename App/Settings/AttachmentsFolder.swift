import Foundation

/// The attachments folder's name as Settings takes it: one folder at the top of the notes folder.
enum AttachmentsFolder {
    /// The name without spaces at its ends, or nil when it is empty, starts with a dot, or holds `/` or `:`.
    static func validated(_ name: String) -> String? {
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty, !trimmed.hasPrefix("."), !trimmed.contains("/"), !trimmed.contains(":") else { return nil }
        return trimmed
    }

    static let problem = "A folder name can't be empty, start with a dot, or hold / or :."
}
