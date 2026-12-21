import Foundation

/// The notes folder's macros (M32.6), each a list of commands in `.margin/macros/<name>.json` as
/// `{"commands": [...]}`. Record Macro hands native the list, and native asks the name and writes
/// the file, since the page writes none.
enum MacroFolder {
    struct Refusal: Error, Equatable {
        let reason: String
    }

    private struct File: Codable {
        var commands: [String]
    }

    static func folder(in root: URL) -> URL {
        root.appendingPathComponent(".margin/macros", isDirectory: true)
    }

    /// Each macro by name. A file that is not a list of commands is left out.
    static func list(in root: URL, icloud: ICloudFile = .system) -> [MacroRow] {
        let folder = folder(in: root)
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return [] }
        return names.filter { $0.hasSuffix(".json") && !$0.hasPrefix(".") }.sorted().compactMap { file in
            guard icloud.isHere(folder.appendingPathComponent(file)), let data = try? Data(contentsOf: folder.appendingPathComponent(file)), let read = try? JSONDecoder().decode(File.self, from: data) else { return nil }
            return MacroRow(name: String(file.dropLast(5)), commands: read.commands)
        }
    }

    /// Why a name cannot be a macro's file, or nil when it can.
    static func problem(name: String, in root: URL) -> String? {
        if name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "A macro needs a name." }
        if name != name.trimmingCharacters(in: .whitespaces) { return "A macro's name cannot start or end with a space." }
        if name.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains) { return "A macro's name cannot hold a control character." }
        if name.contains("/") || name.contains(":") { return "A macro's name cannot hold / or :." }
        if name.hasPrefix(".") { return "A macro's name cannot start with a dot." }
        if name.count > 64 { return "A macro's name is at most 64 characters." }
        if FileManager.default.fileExists(atPath: folder(in: root).appendingPathComponent("\(name).json").path) { return "A macro named \(name) is already in this notes folder." }
        return nil
    }

    static func save(_ commands: [String], named name: String, in root: URL) throws {
        if let problem = problem(name: name, in: root) { throw Refusal(reason: problem) }
        let folder = folder(in: root)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        // Never over a macro written since the name was checked.
        try encoder.encode(File(commands: commands)).write(to: folder.appendingPathComponent("\(name).json"), options: .withoutOverwriting)
    }
}
