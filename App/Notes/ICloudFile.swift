import Foundation
import OSLog

/// Whether a file in the notes folder has its bytes on this Mac. Reading a file iCloud Drive keeps
/// only in the cloud waits on its download, which on 2026-11-18 held the store for 106 seconds, so a
/// read on the store or the main actor asks first. Tests stand in for both, since only iCloud makes
/// such a file.
struct ICloudFile: Sendable {
    var isDataless: @Sendable (URL) -> Bool
    var startDownload: @Sendable (URL) throws -> Void

    static let system = ICloudFile(isDataless: NoteStore.isDataless, startDownload: { try FileManager.default.startDownloadingUbiquitousItem(at: $0) })

    /// True when the file's bytes are here. False when iCloud holds them, once it was asked for them.
    func isHere(_ url: URL) -> Bool {
        guard isDataless(url) else { return true }
        do {
            try startDownload(url)
        } catch {
            Logger(subsystem: "com.tayler.margin", category: "icloud").error("could not start downloading \(url.lastPathComponent, privacy: .public): \(String(describing: error), privacy: .public)")
        }
        return false
    }
}
