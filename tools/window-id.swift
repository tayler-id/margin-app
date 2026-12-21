// Prints "<window id> <width> <height> <scale>" for the one on-screen window of a process
// that is at least panel-sized. Exits 1 when there is no such window or more than one.
import AppKit
import CoreGraphics

guard CommandLine.arguments.count == 2, let pid = Int32(CommandLine.arguments[1]) else {
    FileHandle.standardError.write(Data("usage: window-id.swift <pid>\n".utf8))
    exit(2)
}
let windows = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? [])
    .filter { ($0[kCGWindowOwnerPID as String] as? Int32) == pid }
    .compactMap { info -> (id: Int, bounds: CGRect)? in
        guard let id = info[kCGWindowNumber as String] as? Int,
              let raw = info[kCGWindowBounds as String] as? NSDictionary,
              let bounds = CGRect(dictionaryRepresentation: raw) else { return nil }
        return (id, bounds)
    }
    .filter { $0.bounds.width >= 480 && $0.bounds.height >= 360 }
guard windows.count == 1, let window = windows.first else {
    FileHandle.standardError.write(Data("window-id: expected one panel-sized window for pid \(pid), found \(windows.count)\n".utf8))
    exit(1)
}
let mainHeight = NSScreen.screens.first?.frame.height ?? 0
let appKitFrame = CGRect(x: window.bounds.minX, y: mainHeight - window.bounds.maxY, width: window.bounds.width, height: window.bounds.height)
let scale = NSScreen.screens.first(where: { $0.frame.intersects(appKitFrame) })?.backingScaleFactor ?? 2
print("\(window.id) \(Int(window.bounds.width)) \(Int(window.bounds.height)) \(Int(scale))")
