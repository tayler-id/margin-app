import Foundation

/// The notes folder the user picked in the Files app, kept as a bookmark (M37.3, D54). As Apple's
/// "Providing access to directories" describes, the picker's security-scoped URL is kept as bookmark
/// data and resolved again at the next launch.
struct FolderAccess {
    let defaults: UserDefaults
    private let key = "notesFolderBookmark"

    init(defaults: UserDefaults) {
        self.defaults = defaults
    }

    func remember(_ folder: URL) throws {
        defaults.set(try folder.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil), forKey: key)
    }

    /// The kept folder, or nil when none was picked or the bookmark no longer resolves. A stale
    /// bookmark, such as one for a folder that moved, is written again from where it resolved.
    func resolve() -> URL? {
        guard let data = defaults.data(forKey: key) else { return nil }
        var stale = false
        guard let folder = try? URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale) else { return nil }
        if stale { try? remember(folder) }
        return folder
    }

    func forget() {
        defaults.removeObject(forKey: key)
    }
}
