import Foundation

/// A linked PDF's pages, read once while the file's size and date stay the same (M50.11).
actor LinkedPDFPages {
    private var kept: [String: (stamp: String, pages: [String])] = [:]

    func read(_ file: URL, stamp: String) async -> [String] {
        if let held = kept[file.path], held.stamp == stamp { return held.pages }
        let pages = (try? await RecognizeText.pages(file)) ?? []
        kept[file.path] = (stamp, pages)
        return pages
    }
}
