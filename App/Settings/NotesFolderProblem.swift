import Foundation

/// The plain sentence the first-run view and Settings show when a notes folder cannot be used.
enum NotesFolderProblem {
    static func sentence(for error: any Error, folder: URL) -> String {
        let name = folder.lastPathComponent
        switch (error as? CocoaError)?.code {
        case .fileWriteNoPermission?:
            return "Margin can't create \"\(name)\" in \"\(folder.deletingLastPathComponent().lastPathComponent)\", because you don't have permission to write there."
        case .fileWriteFileExists?:
            return "\"\(name)\" is a file, not a folder. Choose a folder instead."
        case .fileReadNoPermission?:
            return "Margin can't open \"\(name)\", because you don't have permission to read it."
        default:
            return "Margin can't use \"\(name)\". \(error.localizedDescription)"
        }
    }
}
