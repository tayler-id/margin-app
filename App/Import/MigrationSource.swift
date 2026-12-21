import Foundation

/// Where a migration's files are read from: a folder on disk or a zip (M24.11).
struct MigrationSource {
    struct TooManyParts: LocalizedError {
        var errorDescription: String? { "This zip holds more files than Margin imports at once. Unzip it and import the folder." }
    }

    /// A zip with more parts than this is refused.
    static let mostParts = 20_000

    /// Each file's path from the top, with "/" between names.
    var paths: [String] = []
    /// What was not looked at: a hidden folder, an app's settings, and a link to somewhere else.
    var skipped: [String] = []
    var read: (String) throws -> Data = { _ in Data() }

    /// A zip's parts that are files. A part is inflated only when it is read.
    static func zip(_ url: URL, most: Int = MigrationSource.mostParts) throws -> MigrationSource {
        let archive = try ZipArchive(try Data(contentsOf: url, options: .mappedIfSafe))
        let files = archive.names.filter { !$0.hasSuffix("/") }
        guard files.count <= most else { throw TooManyParts() }
        return MigrationSource(paths: files, read: { path in
            guard let data = try archive.part(path) else { throw ZipArchive.Unreadable() }
            return data
        })
    }

    /// A folder's files. A symbolic link is never followed, so nothing outside the folder is read, and a hidden folder is not walked.
    static func folder(_ url: URL) throws -> MigrationSource {
        guard let walk = FileManager.default.enumerator(atPath: url.path) else { throw CocoaError(.fileReadNoSuchFile, userInfo: [NSFilePathErrorKey: url.path]) }
        var source = MigrationSource()
        while let path = walk.nextObject() as? String {
            let name = (path as NSString).lastPathComponent
            switch walk.fileAttributes?[.type] as? FileAttributeType {
            case .typeSymbolicLink:
                source.skipped.append(path)
            case .typeDirectory:
                if name.hasPrefix(".") || Migration.settings.contains(name) {
                    source.skipped.append(path + "/")
                    walk.skipDescendants()
                }
            case .typeRegular:
                source.paths.append(path)
            default:
                break
            }
        }
        source.read = { path in try Data(contentsOf: url.appendingPathComponent(path)) }
        return source
    }
}
