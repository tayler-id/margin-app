import CoreServices
import Foundation

// Watches a temp folder with FSEvents, writes one file a second into it, and prints how long each event took to arrive.
let folder = FileManager.default.temporaryDirectory.appendingPathComponent("fsevents-probe-\(UUID().uuidString)")
try! FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
final class Seen: @unchecked Sendable { var times: [Date] = []; let lock = NSLock() }
let seen = Seen()
var context = FSEventStreamContext(version: 0, info: Unmanaged.passUnretained(seen).toOpaque(), retain: nil, release: nil, copyDescription: nil)
let stream = FSEventStreamCreate(nil, { _, info, count, _, _, _ in
    let seen = Unmanaged<Seen>.fromOpaque(info!).takeUnretainedValue()
    seen.lock.withLock { seen.times.append(Date()) }
}, &context, [folder.path] as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 0.05, UInt32(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagNoDefer))!
let queue = DispatchQueue(label: "probe")
FSEventStreamSetDispatchQueue(stream, queue)
FSEventStreamStart(stream)
Thread.sleep(forTimeInterval: 0.5)
var waits: [String] = []
for n in 1...5 {
    let wrote = Date()
    try! Data("x".utf8).write(to: folder.appendingPathComponent("f\(n).md"))
    var got: Date?
    let deadline = Date().addingTimeInterval(8)
    while Date() < deadline, got == nil {
        Thread.sleep(forTimeInterval: 0.02)
        got = seen.lock.withLock { seen.times.first { $0 >= wrote } }
    }
    waits.append(got.map { String(format: "%.2f s", $0.timeIntervalSince(wrote)) } ?? "none in 8 s")
}
print("events after each of 5 writes: \(waits.joined(separator: ", "))")
FSEventStreamStop(stream)
try? FileManager.default.removeItem(at: folder)
