import Foundation

/// The notes folder the user picked in the Files app, kept as a bookmark (M37.3, D54). As Apple's
/// "Providing access to directories" describes, the picker's security-scoped URL is kept as bookmark
/// data and resolved again at the next launch.
struct FolderAccess {
    let defaults: UserDefaults
    private let key = "notesFolderBookmark"
    private let bookmark: (URL) throws -> Data
    private let resolveData: (Data) throws -> (URL, Bool)

    init(
        defaults: UserDefaults,
        bookmark: @escaping (URL) throws -> Data = { try $0.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) },
        resolve: @escaping (Data) throws -> (URL, Bool) = { data in
            var stale = false
            let folder = try URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
            return (folder, stale)
        }
    ) {
        self.defaults = defaults
        self.bookmark = bookmark
        resolveData = resolve
    }

    func remember(_ folder: URL) throws {
        defaults.set(try bookmark(folder), forKey: key)
    }

    /// The kept folder, or nil when none was picked or the bookmark no longer resolves. A stale
    /// bookmark, such as one for a folder that moved, still resolves, and the model writes it again
    /// once the folder's scope is open, since iOS makes no bookmark of a picked folder outside it (M37.F2).
    func resolve() -> (folder: URL, stale: Bool)? {
        guard let data = defaults.data(forKey: key), let (folder, stale) = try? resolveData(data) else { return nil }
        return (folder, stale)
    }

    func forget() {
        defaults.removeObject(forKey: key)
    }
}

/// Opens and closes a picked folder's security scope, which iOS asks for before the folder is read.
struct SecurityScope: Sendable {
    var start: @Sendable (URL) -> Bool
    var stop: @Sendable (URL) -> Void

    static let system = SecurityScope(start: { $0.startAccessingSecurityScopedResource() }, stop: { $0.stopAccessingSecurityScopedResource() })
}
