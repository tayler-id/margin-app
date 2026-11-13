// Exits 0 when a security prompt is on screen, and 1 when none is. The e2e runs synthesize clicks
// and the Return key, which land on whatever is in front, so they must never run under one.
import CoreGraphics

// UserNotificationCenter draws macOS's own questions, such as "Terminal would like to access data
// from other apps". Its banners belong to another process, NotificationCenter, and are not here.
let owners: Set<String> = ["Automic Vault", "SecurityAgent", "coreautha", "UserNotificationCenter"]
let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
let prompt = windows.first { owners.contains($0[kCGWindowOwnerName as String] as? String ?? "") }
if let prompt {
    print(prompt[kCGWindowOwnerName as String] as? String ?? "")
    exit(0)
}
exit(1)
