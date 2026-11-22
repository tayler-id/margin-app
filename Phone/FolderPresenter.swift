import Foundation

/// Hears another device's change to a file in the notes folder (M37.5, D54). iCloud writes through a
/// file coordinator, which tells each presenter of the folder, the phone's own saves included.
final class FolderPresenter: NSObject, NSFilePresenter, @unchecked Sendable {
    let presentedItemURL: URL?
    let presentedItemOperationQueue: OperationQueue
    private let changed: @Sendable (URL) -> Void

    init(folder: URL, changed: @escaping @Sendable (URL) -> Void) {
        presentedItemURL = folder
        presentedItemOperationQueue = OperationQueue()
        presentedItemOperationQueue.maxConcurrentOperationCount = 1
        self.changed = changed
    }

    func presentedSubitemDidChange(at url: URL) {
        changed(url)
    }

    func presentedSubitem(at oldURL: URL, didMoveTo newURL: URL) {
        changed(oldURL)
        changed(newURL)
    }
}
