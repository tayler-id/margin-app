import Foundation
import KeyboardShortcuts
import OSLog

/// A notes folder Margin remembers (M34, D45), by its path and a name that starts as the folder's.
struct Workspace: Codable, Equatable, Sendable {
    var path: String
    var name: String
    /// The note last open in the folder (M34.3), which a switch opens again.
    var lastNote: String?
    /// The global hotkey that brings Margin forward in this workspace (M34.4).
    var hotkey: KeyboardShortcuts.Shortcut?
    /// Folders of code this workspace reads from (M36.4).
    var repositories: [Repository]?
}

/// A workspace as Settings and the menus show it.
struct WorkspaceRow: Equatable, Sendable {
    var path: String
    var name: String
    var missing: Bool
    var current: Bool
    var hotkey: KeyboardShortcuts.Shortcut? = nil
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
    /// Off when the file is there and macOS would not let Margin read it, so the list it holds is
    /// never written over (M34.F1).
    private var writes = true
    /// Whether a path is a folder. Only `refreshPresence` and `isPresent` call it, off the main thread,
    /// since a stat of a folder on a stale network mount can take seconds (M34.F2).
    private let present: @Sendable (String) -> Bool
    /// The folders the last check found gone.
    private var gone: Set<String> = []

    init(file: URL?, present: @escaping @Sendable (String) -> Bool = WorkspaceStore.isFolder) {
        self.file = file
        self.present = present
        contents = Contents()
        guard let file, FileManager.default.fileExists(atPath: file.path) else { return }
        guard let data = try? Data(contentsOf: file) else {
            writes = false
            Logger(subsystem: "com.tayler.margin", category: "workspaces").error("could not read the workspaces file, so this run keeps its list in memory")
            return
        }
        contents = Self.decode(data, from: file) ?? Contents()
    }

    /// A file that does not decode holds the user's names, so it moves to workspaces.json.bad and the
    /// next save cannot overwrite it.
    private static func decode(_ data: Data, from file: URL) -> Contents? {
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

    nonisolated static func isFolder(_ path: String) -> Bool {
        var directory: ObjCBool = false
        return FileManager.default.fileExists(atPath: path, isDirectory: &directory) && directory.boolValue
    }

    /// Checks each folder off the main thread and keeps which are gone. Answers whether that changed.
    @discardableResult func refreshPresence() async -> Bool {
        let paths = contents.workspaces.map(\.path)
        let present = self.present
        let missing = await Task.detached { Set(paths.filter { !present($0) }) }.value
        defer { gone = missing }
        return missing != gone
    }

    func isPresent(_ path: String) async -> Bool {
        let present = self.present
        return await Task.detached { present(path) }.value
    }

    /// Puts the folder first, keeping the name it was given.
    func opened(_ folder: URL) {
        let path = Self.path(of: folder)
        gone.remove(path)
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

    /// Sets or clears the workspace's hotkey, and answers with why it refused one the panel's hotkey
    /// or another workspace already has.
    func setHotkey(_ shortcut: KeyboardShortcuts.Shortcut?, for path: String, panel: KeyboardShortcuts.Shortcut?) -> String? {
        guard let index = contents.workspaces.firstIndex(where: { $0.path == path }) else { return "Margin has no workspace at \((path as NSString).abbreviatingWithTildeInPath)." }
        if let shortcut {
            if shortcut == panel { return "\(shortcut.description) already shows or hides Margin." }
            if let other = opener(of: shortcut, besides: path) { return "\(shortcut.description) already opens \(other)." }
        }
        guard contents.workspaces[index].hotkey != shortcut else { return nil }
        contents.workspaces[index].hotkey = shortcut
        write()
        return nil
    }

    /// Why the panel's hotkey may not be `shortcut`, when a workspace has it.
    func panelRefusal(_ shortcut: KeyboardShortcuts.Shortcut?) -> String? {
        guard let shortcut, let other = opener(of: shortcut) else { return nil }
        return "\(shortcut.description) already opens \(other)."
    }

    /// The name of the workspace other than `path` whose hotkey is `shortcut`.
    func opener(of shortcut: KeyboardShortcuts.Shortcut, besides path: String? = nil) -> String? {
        contents.workspaces.first { $0.path != path && $0.hotkey == shortcut }?.name
    }

    /// The workspace's repositories, in the order they were added (M36.4).
    func repositories(in folder: URL) -> [Repository] {
        let path = Self.path(of: folder)
        return contents.workspaces.first { $0.path == path }?.repositories ?? []
    }

    /// Adds a repository by its folder's name, numbered when the name is taken, and refuses a folder
    /// the workspace already has.
    func addRepository(_ folder: URL, to workspace: URL) -> String? {
        let path = Self.path(of: workspace)
        guard let index = contents.workspaces.firstIndex(where: { $0.path == path }) else { return "Margin has no workspace at \((path as NSString).abbreviatingWithTildeInPath)." }
        var list = contents.workspaces[index].repositories ?? []
        let repositoryPath = Self.path(of: folder)
        // An origin names a repository before its first slash, so the disk's top, named /, has no name it can hold.
        if repositoryPath == "/" { return "Choose a folder on the disk, not the disk itself." }
        if let same = list.first(where: { $0.path == repositoryPath }) { return "\(same.name) is already a repository of this workspace." }
        let base = folder.standardizedFileURL.lastPathComponent
        var name = base
        var number = 2
        while list.contains(where: { $0.name == name }) {
            name = "\(base) \(number)"
            number += 1
        }
        list.append(Repository(name: name, path: repositoryPath))
        contents.workspaces[index].repositories = list
        write()
        return nil
    }

    func removeRepository(named name: String, from workspace: URL) {
        let path = Self.path(of: workspace)
        guard let index = contents.workspaces.firstIndex(where: { $0.path == path }) else { return }
        contents.workspaces[index].repositories = contents.workspaces[index].repositories?.filter { $0.name != name }
        write()
    }

    func rows(current: URL?) -> [WorkspaceRow] {
        let open = current.map(Self.path)
        return contents.workspaces.map { workspace in
            WorkspaceRow(path: workspace.path, name: workspace.name, missing: gone.contains(workspace.path), current: workspace.path == open, hotkey: workspace.hotkey)
        }
    }

    private func write() {
        guard let file, writes else { return }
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
