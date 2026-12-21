import CryptoKit
import Foundation

/// A plugin's `manifest.json` (M32.2): what it is and what it adds. Margin reads it here and runs nothing.
struct PluginManifest: Codable, Equatable, Sendable {
    struct Item: Codable, Equatable, Sendable {
        var id: String
        var title: String
    }

    var name: String
    var version: String
    var main: String
    var commands: [Item] = []
    var slash: [Item] = []
    var blocks: [String] = []
}

extension PluginManifest {
    init(from decoder: Decoder) throws {
        let fields = try decoder.container(keyedBy: CodingKeys.self)
        self.init(
            name: try fields.decode(String.self, forKey: .name),
            version: try fields.decode(String.self, forKey: .version),
            main: try fields.decode(String.self, forKey: .main),
            commands: try fields.decodeIfPresent([Item].self, forKey: .commands) ?? [],
            slash: try fields.decodeIfPresent([Item].self, forKey: .slash) ?? [],
            blocks: try fields.decodeIfPresent([String].self, forKey: .blocks) ?? []
        )
    }
}

/// One folder under `.margin/plugins/`, as Settings lists it: its manifest when it reads, and why
/// it cannot be turned on when it cannot.
struct PluginListing: Equatable, Sendable {
    var name: String
    var manifest: PluginManifest?
    var problem: String?

    /// The line under the plugin's name in Settings: why it cannot be turned on, or what it adds.
    var summary: String {
        if let problem { return problem }
        guard let manifest else { return "" }
        var parts: [String] = []
        if !manifest.commands.isEmpty { parts.append(Self.count(manifest.commands.count, "command")) }
        if !manifest.slash.isEmpty { parts.append(Self.count(manifest.slash.count, "slash row")) }
        if !manifest.blocks.isEmpty { parts.append("blocks for \(Self.listed(manifest.blocks))") }
        return parts.isEmpty ? "Version \(manifest.version)." : "Version \(manifest.version), with \(Self.listed(parts))."
    }

    private static func count(_ number: Int, _ noun: String) -> String {
        "\(number) \(noun)\(number == 1 ? "" : "s")"
    }

    private static func listed(_ words: [String]) -> String {
        guard let last = words.last, words.count > 1 else { return words.joined() }
        return words.dropLast().joined(separator: ", ") + " and " + last
    }
}

enum PluginFolder {
    /// The fenced blocks Margin draws itself: Mermaid, a schema's diagram, KaTeX, calc's answers and a base.
    static let drawn: Set<String> = ["mermaid", "sql", "math", "calc", "base"]

    /// Whether a batch of folder events names the plugins folder or anything in it, so the page and
    /// Settings hear of a plugin whose manifest broke, or one added or taken away (M32.F2).
    static func touched(_ paths: [String]) -> Bool {
        paths.contains { $0.contains("/.margin/plugins/") || $0.hasSuffix("/.margin/plugins") }
    }

    static func list(in notesRoot: URL, icloud: ICloudFile = .system) -> [PluginListing] {
        let base = notesRoot.appendingPathComponent(".margin/plugins", isDirectory: true)
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: base.path) else { return [] }
        return names.filter { !$0.hasPrefix(".") }.sorted().compactMap { name in
            var isDirectory: ObjCBool = false
            let folder = base.appendingPathComponent(name, isDirectory: true)
            guard FileManager.default.fileExists(atPath: folder.path, isDirectory: &isDirectory), isDirectory.boolValue else { return nil }
            return read(folder, icloud: icloud)
        }
    }

    static func read(_ folder: URL, icloud: ICloudFile = .system) -> PluginListing {
        let name = folder.lastPathComponent
        let file = folder.appendingPathComponent("manifest.json")
        guard icloud.isHere(file) else { return PluginListing(name: name, problem: "Its manifest.json is still downloading from iCloud.") }
        guard let data = try? Data(contentsOf: file) else {
            return PluginListing(name: name, problem: "It has no manifest.json.")
        }
        guard let manifest = try? JSONDecoder().decode(PluginManifest.self, from: data) else {
            return PluginListing(name: name, problem: "Its manifest.json is not JSON Margin can read.")
        }
        return PluginListing(name: name, manifest: manifest, problem: problem(of: manifest, in: folder))
    }

    private static func problem(of manifest: PluginManifest, in folder: URL) -> String? {
        let name = folder.lastPathComponent
        if manifest.name != name { return "Its manifest names it \(manifest.name), and its folder is \(name)." }
        if name.wholeMatch(of: /[a-z0-9][a-z0-9-]*/) == nil { return "Its name \(name) is not lower-case letters, digits and hyphens, which a frame's address needs." }
        if manifest.version.wholeMatch(of: /[0-9]+\.[0-9]+\.[0-9]+/) == nil { return "Its version is \(manifest.version), not three numbers such as 1.2.3." }
        let outside = "Its main file \(manifest.main) is outside its folder."
        if manifest.main.hasPrefix("/") || manifest.main.split(separator: "/").contains("..") { return outside }
        // Native serves no hidden part of a plugin's folder, so such a main file could never start.
        if manifest.main.split(separator: "/").contains(where: { $0.hasPrefix(".") }) { return "Its main file \(manifest.main) is hidden or in a hidden folder, and Margin serves neither." }
        let main = folder.appendingPathComponent(manifest.main)
        var isDirectory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: main.path, isDirectory: &isDirectory), !isDirectory.boolValue else { return "Its main file \(manifest.main) is not there." }
        guard main.resolvingSymlinksInPath().path.hasPrefix(folder.resolvingSymlinksInPath().path + "/") else { return outside }
        guard manifest.main.hasSuffix(".js") else { return "Its main file \(manifest.main) is not a .js file." }
        var seen: Set<String> = []
        for (item, kind) in manifest.commands.map({ ($0, "command") }) + manifest.slash.map({ ($0, "slash row") }) {
            guard item.id.wholeMatch(of: /[a-z0-9][a-z0-9-]*/) != nil else { return "The id \(item.id) is not lower-case letters, digits and hyphens." }
            guard seen.insert(item.id).inserted else { return "The id \(item.id) is used twice." }
            if item.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "The \(kind) \(item.id) has no title." }
        }
        for language in manifest.blocks {
            guard language.wholeMatch(of: /[a-z0-9+-]+/) != nil else { return "The block language \(language) is not one word of lower-case letters, digits, + and -." }
            if drawn.contains(language) { return "It claims \(language) blocks, which Margin draws itself." }
        }
        return nil
    }
}

/// Which plugins the user turned on, for each notes folder, kept in Margin's Application Support
/// folder and never in the notes folder, so a folder copied from someone else runs nothing by itself.
final class PluginSwitches: Sendable {
    struct Refusal: Error, Equatable {
        let reason: String
    }

    static let standardFile = URL.applicationSupportDirectory.appendingPathComponent("Margin/plugins.json")

    let file: URL

    init(file: URL = standardFile) {
        self.file = file
    }

    /// An isolated run keeps its switches in a temporary folder of its own, as it keeps connections
    /// in memory, so it never turns the user's plugins on or off (M8-P2-4).
    static func forRun(isolated: Bool) -> PluginSwitches {
        isolated ? PluginSwitches(file: FileManager.default.temporaryDirectory.appendingPathComponent("margin-\(getpid())/plugins.json")) : PluginSwitches()
    }

    /// The folder's name, then the start of a hash of its path, as its snapshot folder is named.
    static func key(for notesFolder: URL) -> String {
        let folder = notesFolder.standardizedFileURL
        let hash = SHA256.hash(data: Data(folder.path.utf8)).prefix(6).map { String(format: "%02x", $0) }.joined()
        return "\(folder.lastPathComponent) \(hash)"
    }

    /// Every folder's choices, or nil when the file is there and does not read.
    private func saved() -> [String: [String]]? {
        guard FileManager.default.fileExists(atPath: file.path) else { return [:] }
        guard let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode([String: [String]].self, from: data)
    }

    /// Each plugin that is on with what it adds, which the page makes a frame for (M32.31).
    func specs(in notesRoot: URL?) -> [PluginSpec] {
        guard let notesRoot else { return [] }
        let on = on(in: notesRoot)
        return PluginFolder.list(in: notesRoot).filter { on.contains($0.name) }.compactMap { listing in
            listing.manifest.map { PluginSpec(name: listing.name, commands: $0.commands, slash: $0.slash, blocks: $0.blocks) }
        }
    }

    /// The plugins turned on for this folder whose folders still read with no problem.
    func on(in notesRoot: URL) -> Set<String> {
        let wanted = Set(saved()?[Self.key(for: notesRoot)] ?? [])
        let sound = Set(PluginFolder.list(in: notesRoot).filter { $0.problem == nil }.map(\.name))
        return wanted.intersection(sound)
    }

    func set(_ name: String, on: Bool, in notesRoot: URL) throws {
        if on {
            guard let listing = PluginFolder.list(in: notesRoot).first(where: { $0.name == name }) else {
                throw Refusal(reason: "There is no plugin named \(name) in this notes folder.")
            }
            if let problem = listing.problem { throw Refusal(reason: "\(name) cannot be turned on. \(problem)") }
        }
        guard var all = saved() else {
            throw Refusal(reason: "Margin cannot read plugins.json in its Application Support folder, so it changed nothing.")
        }
        let key = Self.key(for: notesRoot)
        var names = Set(all[key] ?? [])
        if on { names.insert(name) } else { names.remove(name) }
        all[key] = names.isEmpty ? nil : names.sorted()
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(all).write(to: file, options: .atomic)
    }
}
