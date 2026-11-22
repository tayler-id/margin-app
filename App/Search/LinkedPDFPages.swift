import Foundation

/// A linked PDF's pages, read once while the file's size and date stay the same (M50.11), its scanned
/// pages read with Vision only once a later pass asks, and the 64 files read last kept (M50.F3).
actor LinkedPDFPages {
    private struct Entry {
        var stamp: String
        var scanned: Bool
        var pages: [String]
    }

    private static let most = 64
    private var kept: [String: Entry] = [:]
    private var order: [String] = []

    var count: Int { kept.count }

    func read(_ file: URL, stamp: String, scan: Bool) async -> [String] {
        let key = file.path
        if let held = kept[key], held.stamp == stamp, held.scanned || !scan {
            touch(key)
            return held.pages
        }
        let pages = (try? await RecognizeText.pages(file, scan: scan)) ?? []
        kept[key] = Entry(stamp: stamp, scanned: scan, pages: pages)
        touch(key)
        while order.count > Self.most { kept[order.removeFirst()] = nil }
        return pages
    }

    private func touch(_ key: String) {
        order.removeAll { $0 == key }
        order.append(key)
    }
}

/// Whether a folder's PDF reads use Vision for scanned pages yet. It turns on once the first fill
/// ends and stays on for that folder, so later fills keep what Vision read (M50.F3).
final class PDFScanSwitch: @unchecked Sendable {
    private let lock = NSLock()
    private var value = false
    private var met = false
    var on: Bool {
        get { lock.withLock { value } }
        set { lock.withLock { value = newValue } }
    }

    /// A first-pass read met a page with no text of its own, so the second pass has work.
    var needed: Bool {
        get { lock.withLock { met } }
        set { lock.withLock { met = newValue } }
    }
}
