#if PERF_PROBES
import AppKit

/// The probes for cold launch and for opening large notes. Each writes one JSON result and exits;
/// tools/perf-app.sh runs them and turns the results into build/perf rows. They exit rather than
/// call NSApp.terminate, whose quit handler starts a main-actor task that cannot run while the
/// probe's own task waits inside terminate.
@MainActor enum AppProbes {
    private static func write(_ result: [String: Any], to url: URL) {
        do {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: url)
        } catch {
            FileHandle.standardError.write(Data("probe: could not write \(url.path): \(error)\n".utf8))
        }
    }

    private static func milliseconds(since start: ContinuousClock.Instant) -> Double {
        (ContinuousClock.now - start) / .milliseconds(1)
    }

    /// From main to the editor page's ready, the moment the panel can open with its editor.
    static func coldLaunch(editor: EditorHost, to url: URL) async {
        await editor.waitUntilReady()
        write(["ms": milliseconds(since: launchStart)], to: url)
        exit(0)
    }

    /// Opens each note of 9 MB or more once, timing each until the page has applied it and the
    /// editor takes typing. It waits for the note Margin opens at launch and the index build to
    /// settle first, and leaves that note out, so no open comes from the page's state cache.
    static func openLargeNotes(model: AppModel, editor: EditorHost, to url: URL) async {
        await editor.waitUntilReady()
        for _ in 0..<600 where model.openNote == nil { try? await Task.sleep(for: .milliseconds(50)) }
        try? await Task.sleep(for: .seconds(3))
        let large = model.notes.filter { $0.size >= 9_000_000 && $0.id != model.openNote }.sorted { $0.id.relativePath < $1.id.relativePath }
        var times: [Double] = []
        for note in large {
            let start = ContinuousClock.now
            await model.open(note.id)
            times.append(milliseconds(since: start))
        }
        write(["opens": times, "bytes": large.map(\.size), "notes": model.notes.count], to: url)
        exit(0)
    }
}
#endif
