// Exits 0 when a security prompt is on screen, and 1 when none is. The e2e runs synthesize clicks
// and the Return key, which land on whatever is in front, so they must never run under one.
import CoreGraphics

let owners: Set<String> = ["Automic Vault", "SecurityAgent", "coreautha"]
let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
let prompt = windows.first { owners.contains($0[kCGWindowOwnerName as String] as? String ?? "") }
if let prompt {
    print(prompt[kCGWindowOwnerName as String] as? String ?? "")
    exit(0)
}
exit(1)
