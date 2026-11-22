import Foundation
import OSLog

/// A notes folder Margin remembers (M34, D45), by its path and a name that starts as the folder's.
struct Workspace: Codable, Equatable, Sendable {
    var path: String
    var name: String
    /// The note last open in the folder (M34.3), which a switch opens again.
    var lastNote: String?
}

/// A workspace as Settings and the menus show it.
struct WorkspaceRow: Equatable, Sendable {
    var path: String
    var name: String
    var missing: Bool
    var current: Bool
}

/// Every folder chosen as the notes folder, newest first and each once. A normal run keeps them in
/// ~/Library/Application Support/Margin/workspaces.json. With no file, as in tests and isolated runs,
/// they live in memory.
@MainActor final class WorkspaceStore {
    struct Contents: Codable, Equatable {
        var workspaces: [Workspace] = []
        var version = 1
    }

    static var standardFile: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/workspaces.json")
    }

    let file: URL?
    private var contents: Contents

    init(file: URL?) {
        self.file = file
        contents = file.flatMap(Self.read) ?? Contents()
    }

    /// A file that does not decode holds the user's names, so it moves to workspaces.json.bad and the
    /// next save cannot overwrite it.
    private static func read(_ file: URL) -> Contents? {
        guard let data = try? Data(contentsOf: file) else { return nil }
        do {
            return try JSONDecoder().decode(Contents.self, from: data)
        } catch {
            let aside = file.appendingPathExtension("bad")
            try? FileManager.default.removeItem(at: aside)
            try? FileManager.default.moveItem(at: file, to: aside)
            Logger(subsystem: "com.tayler.margin", category: "workspaces").error("moved an unreadable workspaces file aside: \(String(describing: error), privacy: .public)")
            return nil
        }
    }

    var workspaces: [Workspace] { contents.workspaces }

    static func path(of folder: URL) -> String { folder.standardizedFileURL.path }

    /// Puts the folder first, keeping the name it was given.
    func opened(_ folder: URL) {
        let path = Self.path(of: folder)
        let kept = contents.workspaces.first { $0.path == path }
        contents.workspaces.removeAll { $0.path == path }
        contents.workspaces.insert(kept ?? Workspace(path: path, name: folder.standardizedFileURL.lastPathComponent), at: 0)
        write()
    }

    /// Refuses a name that is only spaces and a folder not on the list.
    @discardableResult func rename(_ path: String, to name: String) -> Bool {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, let index = contents.workspaces.firstIndex(where: { $0.path == path }) else { return false }
        contents.workspaces[index].name = name
        write()
        return true
    }

    func remove(_ path: String) {
        guard contents.workspaces.contains(where: { $0.path == path }) else { return }
        contents.workspaces.removeAll { $0.path == path }
        write()
    }

    /// Keeps the note open in the folder, writing only when it changed.
    func noted(_ note: NoteID, in folder: URL) {
        let path = Self.path(of: folder)
        guard let index = contents.workspaces.firstIndex(where: { $0.path == path }), contents.workspaces[index].lastNote != note.relativePath else { return }
        contents.workspaces[index].lastNote = note.relativePath
        write()
    }

    func lastNote(in folder: URL) -> NoteID? {
        let path = Self.path(of: folder)
        return contents.workspaces.first { $0.path == path }?.lastNote.map(NoteID.init(relativePath:))
    }

    func rows(current: URL?) -> [WorkspaceRow] {
        let open = current.map(Self.path)
        return contents.workspaces.map { workspace in
            var directory: ObjCBool = false
            let present = FileManager.default.fileExists(atPath: workspace.path, isDirectory: &directory) && directory.boolValue
            return WorkspaceRow(path: workspace.path, name: workspace.name, missing: !present, current: workspace.path == open)
        }
    }

    private func write() {
        guard let file else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            try encoder.encode(contents).write(to: file, options: .atomic)
        } catch {
            Logger(subsystem: "com.tayler.margin", category: "workspaces").error("could not save workspaces: \(String(describing: error), privacy: .public)")
        }
    }
}
