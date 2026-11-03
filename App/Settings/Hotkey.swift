import KeyboardShortcuts

/// Listens for the global shortcut and runs `action` on each key down. Margin keeps the shortcut
/// in its own settings and hands it here, so a test run never registers the user's.
@MainActor final class Hotkey {
    typealias Events = @MainActor (KeyboardShortcuts.Shortcut) -> AsyncStream<KeyboardShortcuts.EventType>

    private let events: Events
    private let action: @MainActor () -> Void
    private(set) var shortcut: KeyboardShortcuts.Shortcut?
    private var listening: Task<Void, Never>?

    init(events: @escaping Events = { KeyboardShortcuts.events(for: $0) }, action: @escaping @MainActor () -> Void) {
        self.events = events
        self.action = action
    }

    /// Stops listening for the old shortcut and starts on `shortcut`, or stays off for nil.
    func listen(to shortcut: KeyboardShortcuts.Shortcut?) {
        listening?.cancel()
        listening = nil
        self.shortcut = shortcut
        guard let shortcut else { return }
        let stream = events(shortcut)
        listening = Task { [action] in
            for await event in stream where event == .keyDown { action() }
        }
    }
}
