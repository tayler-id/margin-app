import CoreServices
import Foundation

/// One delivery from FSEvents: the paths that changed, and whether events were dropped or the
/// root changed so only a full rescan is safe.
struct FolderEvents: Equatable, Sendable {
    var paths: [String]
    var rescan: Bool
}

/// An FSEvents stream on the notes root with file-level events and 100 ms latency. It also
/// watches the root itself, so a renamed, deleted or unmounted root asks for a rescan. Each
/// delivery arrives on `events` in order, and stop() finishes the stream.
final class FolderWatcher: Sendable {
    let events: AsyncStream<FolderEvents>
    private let continuation: AsyncStream<FolderEvents>.Continuation
    private let stream: Stream

    /// Owns the FSEventStreamRef. FSEvents calls back on `queue` only, and stop() runs once.
    private final class Stream: @unchecked Sendable {
        var ref: FSEventStreamRef?
        let queue = DispatchQueue(label: "com.tayler.margin.folder-watcher")
    }

    init?(root: URL, latency: CFTimeInterval = 0.1) {
        (events, continuation) = AsyncStream.makeStream(of: FolderEvents.self)
        stream = Stream()
        let sink = Unmanaged.passRetained(Sink(continuation)).toOpaque()
        var context = FSEventStreamContext(version: 0, info: sink, retain: nil, release: { info in
            if let info { Unmanaged<Sink>.fromOpaque(info).release() }
        }, copyDescription: nil)
        let flags = FSEventStreamCreateFlags(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagUseCFTypes | kFSEventStreamCreateFlagNoDefer | kFSEventStreamCreateFlagWatchRoot)
        guard let ref = FSEventStreamCreate(nil, { _, info, count, paths, flags, _ in
            guard let info else { return }
            let sink = Unmanaged<Sink>.fromOpaque(info).takeUnretainedValue()
            let changed = (unsafeBitCast(paths, to: NSArray.self) as? [String]) ?? []
            let rescanFlags = FSEventStreamEventFlags(
                kFSEventStreamEventFlagMustScanSubDirs | kFSEventStreamEventFlagUserDropped | kFSEventStreamEventFlagKernelDropped | kFSEventStreamEventFlagRootChanged
                    | kFSEventStreamEventFlagMount | kFSEventStreamEventFlagUnmount | kFSEventStreamEventFlagEventIdsWrapped
            )
            let rescan = (0..<count).contains { flags[$0] & rescanFlags != 0 }
            sink.continuation.yield(FolderEvents(paths: changed, rescan: rescan))
        }, &context, [root.resolvingSymlinksInPath().path] as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), latency, flags) else {
            Unmanaged<Sink>.fromOpaque(sink).release()
            continuation.finish()
            return nil
        }
        stream.ref = ref
        FSEventStreamSetDispatchQueue(ref, stream.queue)
        guard FSEventStreamStart(ref) else {
            stop()
            return nil
        }
    }

    deinit {
        stop()
    }

    private final class Sink: @unchecked Sendable {
        let continuation: AsyncStream<FolderEvents>.Continuation
        init(_ continuation: AsyncStream<FolderEvents>.Continuation) { self.continuation = continuation }
    }

    func stop() {
        stream.queue.sync {
            guard let ref = stream.ref else { return }
            stream.ref = nil
            FSEventStreamStop(ref)
            FSEventStreamInvalidate(ref)
            FSEventStreamRelease(ref)
        }
        continuation.finish()
    }
}
