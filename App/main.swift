import AppKit

/// When main started, for the cold launch probe.
let launchStart = ContinuousClock.now

let delegate = AppDelegate()
NSApplication.shared.delegate = delegate
NSApplication.shared.run()
