import AppKit
import Foundation

/// Export Notes Folder… (M24.28): every note Margin lists and every file inside the notes folder a
/// note names, copied byte for byte at its own path into a new folder.
enum FolderExport {
    struct Outcome: Equatable, Sendable {
        var notes: Int
        var files: Int
        var leftOut: Int
    }

    /// "Exported 412 notes and 37 files.", with the singulars, and how many iCloud left out.
    static func words(_ outcome: Outcome) -> String {
        let notes = outcome.notes == 1 ? "1 note" : "\(outcome.notes) notes"
        let files = outcome.files == 1 ? "1 file" : "\(outcome.files) files"
        let left = outcome.leftOut == 0 ? "" : " Left out \(outcome.leftOut) that iCloud has not put on this Mac."
        return "Exported \(notes) and \(files).\(left)"
    }

    /// Copies `notes` and then `assets`, paths in `root`, into `folder`. A path with a hidden part,
    /// one that leaves `root`, and one that is missing are passed over, and one iCloud has not put
    /// on this Mac is counted as left out. The folder may not be the notes folder, sit inside it or
    /// hold it, and one already there, which the save panel's Replace confirmed, goes to the Trash.
    static func write(notes: [String], assets: [String], from root: URL, to folder: URL, isOnThisMac: (URL) -> Bool = BackupStore.downloaded, trash: (URL) throws -> URL) throws -> Outcome {
        let files = FileManager.default
        let notesPath = root.standardizedFileURL.resolvingSymlinksInPath().path
        let target = folder.standardizedFileURL.resolvingSymlinksInPath().path
        guard target != notesPath, !target.hasPrefix(notesPath + "/"), !notesPath.hasPrefix(target + "/") else { throw Exporter.MarkdownExportError.overlapsNotes }
        if files.fileExists(atPath: folder.path) { _ = try trash(folder) }
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        /// True when it copied the path, false when iCloud has not put it on this Mac, nil when it passed over it.
        func copy(_ path: String) throws -> Bool? {
            guard !path.split(separator: "/").contains(where: { $0.hasPrefix(".") }) else { return nil }
            let source = root.appendingPathComponent(path).standardizedFileURL
            guard source.resolvingSymlinksInPath().path.hasPrefix(notesPath + "/") else { return nil }
            guard files.fileExists(atPath: source.path) else {
                let placeholder = source.deletingLastPathComponent().appendingPathComponent(".\(source.lastPathComponent).icloud")
                return files.fileExists(atPath: placeholder.path) ? false : nil
            }
            guard isOnThisMac(source) else { return false }
            let destination = folder.appendingPathComponent(path)
            try files.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
            try files.copyItem(at: source, to: destination)
            return true
        }
        var outcome = Outcome(notes: 0, files: 0, leftOut: 0)
        for path in notes {
            switch try copy(path) {
            case true?: outcome.notes += 1
            case false?: outcome.leftOut += 1
            case nil: break
            }
        }
        for path in Set(assets).subtracting(notes).sorted() {
            switch try copy(path) {
            case true?: outcome.files += 1
            case false?: outcome.leftOut += 1
            case nil: break
            }
        }
        return outcome
    }
}

/// The save panel for Export Notes Folder…, for a folder named for the notes folder.
@MainActor enum FolderExportPanel {
    static func ask(name: String, over window: NSWindow) async -> URL? {
        let save = NSSavePanel()
        save.canCreateDirectories = true
        save.nameFieldStringValue = name
        save.message = "Margin writes each note and the files the notes name into a new folder."
        guard await save.beginSheetModal(for: window) == .OK else { return nil }
        return save.url
    }
}
