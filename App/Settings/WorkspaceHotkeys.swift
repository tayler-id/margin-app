import KeyboardShortcuts

/// Listens for each workspace's hotkey and runs `action` with the workspace's path on a press (M34.4).
@MainActor final class WorkspaceHotkeys {
    private let events: Hotkey.Events
    private let action: @MainActor (String) -> Void

    init(events: @escaping Hotkey.Events = { KeyboardShortcuts.events(for: $0) }, action: @escaping @MainActor (String) -> Void) {
        self.events = events
        self.action = action
    }

    private var listening: [String: Hotkey] = [:]

    /// Stops each listener whose workspace lost or changed its hotkey and starts one for each new one,
    /// so an unchanged hotkey keeps listening.
    func listen(to rows: [WorkspaceRow]) {
        var wanted: [String: KeyboardShortcuts.Shortcut] = [:]
        for row in rows { if let hotkey = row.hotkey { wanted[row.path] = hotkey } }
        for (path, hotkey) in listening where wanted[path] != hotkey.shortcut {
            hotkey.listen(to: nil)
            listening[path] = nil
        }
        for (path, shortcut) in wanted where listening[path] == nil {
            let hotkey = Hotkey(events: events) { [action] in action(path) }
            hotkey.listen(to: shortcut)
            listening[path] = hotkey
        }
    }
}
