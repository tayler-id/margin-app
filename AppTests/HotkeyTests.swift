import KeyboardShortcuts
import XCTest
@testable import Margin

/// Hands out a stream per shortcut that a test drives, and records the ones that ended.
@MainActor
final class FakeHotkeyEvents {
    private var continuations: [KeyboardShortcuts.Shortcut: AsyncStream<KeyboardShortcuts.EventType>.Continuation] = [:]
    private(set) var ended: [KeyboardShortcuts.Shortcut] = []

    func stream(for shortcut: KeyboardShortcuts.Shortcut) -> AsyncStream<KeyboardShortcuts.EventType> {
        let (stream, continuation) = AsyncStream<KeyboardShortcuts.EventType>.makeStream()
        continuation.onTermination = { _ in Task { @MainActor in self.ended.append(shortcut) } }
        continuations[shortcut] = continuation
        return stream
    }

    func press(_ event: KeyboardShortcuts.EventType, on shortcut: KeyboardShortcuts.Shortcut) throws {
        let continuation = try XCTUnwrap(continuations[shortcut], "nothing listens for \(shortcut)")
        continuation.yield(event)
    }
}

@MainActor
final class Counter {
    var count = 0
}

@MainActor
final class HotkeyTests: XCTestCase {
    private let controlOptionN = KeyboardShortcuts.Shortcut(.n, modifiers: [.control, .option])
    private let commandShiftSpace = KeyboardShortcuts.Shortcut(.space, modifiers: [.command, .shift])

    private func until(_ condition: () -> Bool) async throws {
        for _ in 0..<200 where !condition() { try await Task.sleep(for: .milliseconds(5)) }
    }

    /// Each key down toggles once, key up does nothing, and a new shortcut replaces the old one.
    func testKeyDownTogglesAndANewShortcutReplacesTheOld() async throws {
        let fake = FakeHotkeyEvents()
        let toggles = Counter()
        let hotkey = Hotkey(events: { fake.stream(for: $0) }) { toggles.count += 1 }

        hotkey.listen(to: controlOptionN)
        try fake.press(.keyDown, on: controlOptionN)
        try await until { toggles.count == 1 }
        try fake.press(.keyUp, on: controlOptionN)
        try await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(toggles.count, 1, "key down toggles, key up does not")

        hotkey.listen(to: commandShiftSpace)
        try await until { fake.ended == [controlOptionN] }
        XCTAssertEqual(fake.ended, [controlOptionN], "the old shortcut stopped listening")
        try fake.press(.keyDown, on: commandShiftSpace)
        try await until { toggles.count == 2 }
        XCTAssertEqual(toggles.count, 2)

        hotkey.listen(to: nil)
        try await until { fake.ended.count == 2 }
        XCTAssertEqual(fake.ended, [controlOptionN, commandShiftSpace], "off listens for nothing")
        XCTAssertNil(hotkey.shortcut)
    }

    /// Settings shows the stored shortcut, and a change from the recorder reaches native once.
    func testTheRecorderChangeReachesNative() {
        let model = SettingsModel()
        var told: [KeyboardShortcuts.Shortcut?] = []
        model.onHotkeyChange = { told.append($0) }
        model.show(hotkey: controlOptionN)
        XCTAssertEqual(model.hotkey, controlOptionN)
        XCTAssertTrue(told.isEmpty, "filling the window tells native nothing")
        model.setHotkey(commandShiftSpace)
        XCTAssertEqual(model.hotkey, commandShiftSpace)
        model.setHotkey(nil)
        XCTAssertEqual(told, [commandShiftSpace, nil])
    }
}
