import Foundation
import OSLog

/// What the panel shows that a saved layout holds (M24.60).
struct PanelLayout: Codable, Equatable, Sendable {
    var listShown: Bool
    var foldersShown: Bool
    var width: Double
    var height: Double
}

/// A layout saved under a name (M24.60): the page's tabs and reference note, the panel's columns
/// and size, and the mode.
struct SavedLayout: Codable, Equatable, Sendable {
    var name: String
    var tabs: [String]
    var current: Int
    var reference: String?
    var mode: EditorMode
    var panel: PanelLayout
}

/// Saved layouts per notes folder, as Obsidian's Workspaces keeps them per vault. A normal run keeps
/// them in ~/Library/Application Support/Margin/layouts.json, keyed as pins.json is, since tabs are
/// paths inside one folder. With no file, as in tests and isolated runs, they live in memory.
@MainActor final class LayoutStore {
    struct Contents: Codable, Equatable {
        var roots: [String: [SavedLayout]] = [:]
        var version = 1
    }

    static var standardFile: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/layouts.json")
    }

    let file: URL?
    private var contents: Contents
    private let log = Logger(subsystem: "com.tayler.margin", category: "layouts")

    init(file: URL?) {
        self.file = file
        contents = file.flatMap(Self.read) ?? Contents()
    }

    /// A file that does not decode holds other folders' layouts, so it moves to layouts.json.bad and
    /// the next save cannot overwrite it.
    private static func read(_ file: URL) -> Contents? {
        guard let data = try? Data(contentsOf: file) else { return nil }
        do {
            return try JSONDecoder().decode(Contents.self, from: data)
        } catch {
            let aside = file.appendingPathExtension("bad")
            try? FileManager.default.removeItem(at: aside)
            try? FileManager.default.moveItem(at: file, to: aside)
            Logger(subsystem: "com.tayler.margin", category: "layouts").error("moved an unreadable layouts file aside: \(String(describing: error), privacy: .public)")
            return nil
        }
    }

    /// The folder's layouts, by name as Finder sorts names.
    func layouts(in root: URL) -> [SavedLayout] {
        (contents.roots[PinStore.key(for: root)] ?? []).sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    /// Saves `layout`, in place of one of the same name, and says whether there was one.
    @discardableResult func save(_ layout: SavedLayout, in root: URL) -> Bool {
        let key = PinStore.key(for: root)
        var saved = contents.roots[key] ?? []
        let replaced = saved.contains { $0.name == layout.name }
        saved.removeAll { $0.name == layout.name }
        saved.append(layout)
        contents.roots[key] = saved
        write()
        return replaced
    }

    func delete(named name: String, in root: URL) {
        let key = PinStore.key(for: root)
        guard var saved = contents.roots[key], saved.contains(where: { $0.name == name }) else { return }
        saved.removeAll { $0.name == name }
        contents.roots[key] = saved.isEmpty ? nil : saved
        write()
    }

    private func write() {
        guard let file else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            try encoder.encode(contents).write(to: file, options: .atomic)
        } catch {
            log.error("could not save layouts: \(String(describing: error), privacy: .public)")
        }
    }
}
