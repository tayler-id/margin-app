import Foundation
import KeyboardShortcuts

/// Where settings live: UserDefaults for the app, memory for tests and runs with their own notes folder.
protocol SettingsStorage: AnyObject {
    func object(forKey key: String) -> Any?
    func string(forKey key: String) -> String?
    func set(_ value: Any?, forKey key: String)
}

extension UserDefaults: SettingsStorage {}

/// Settings kept only while the app runs.
final class MemorySettings: SettingsStorage {
    private var values: [String: Any] = [:]
    func object(forKey key: String) -> Any? { values[key] }
    func string(forKey key: String) -> String? { values[key] as? String }
    func set(_ value: Any?, forKey key: String) { values[key] = value }
}

/// Settings, each key spelled once, here.
@MainActor final class AppSettings {
    private let defaults: any SettingsStorage

    init(defaults: any SettingsStorage = UserDefaults.standard) {
        self.defaults = defaults
    }

    /// A run with its own notes folder, such as a test or make run, keeps its settings in memory,
    /// so it never changes the user's.
    static func forRun(isolated: Bool) -> AppSettings {
        AppSettings(defaults: isolated ? MemorySettings() : UserDefaults.standard)
    }

    /// The editor and preview text size in points, 14 until the user changes it.
    var fontSize: Double {
        get { defaults.object(forKey: "fontSize") as? Double ?? 14 }
        set { defaults.set(newValue, forKey: "fontSize") }
    }

    /// Whether the preview and exports load images from the web. On until the user turns it off.
    var remoteImages: Bool {
        get { defaults.object(forKey: "remoteImages") as? Bool ?? true }
        set { defaults.set(newValue, forKey: "remoteImages") }
    }

    /// The panel size the user last resized to, or nil before any resize.
    var panelSize: CGSize? {
        get {
            guard let width = defaults.object(forKey: "panelWidth") as? Double, let height = defaults.object(forKey: "panelHeight") as? Double else { return nil }
            return CGSize(width: width, height: height)
        }
        set {
            defaults.set(newValue.map { Double($0.width) }, forKey: "panelWidth")
            defaults.set(newValue.map { Double($0.height) }, forKey: "panelHeight")
        }
    }

    /// The global shortcut that toggles the panel, ⌃⌥N until the user changes it. Nil means off.
    var hotkey: KeyboardShortcuts.Shortcut? {
        get {
            switch defaults.object(forKey: "hotkey") {
            case nil: Self.defaultHotkey
            case let data as Data: (try? JSONDecoder().decode(KeyboardShortcuts.Shortcut.self, from: data)) ?? Self.defaultHotkey
            default: nil
            }
        }
        set {
            if let newValue, let data = try? JSONEncoder().encode(newValue) {
                defaults.set(data, forKey: "hotkey")
            } else {
                defaults.set(false, forKey: "hotkey")
            }
        }
    }

    static let defaultHotkey = KeyboardShortcuts.Shortcut(.n, modifiers: [.control, .option])

    var notesRootPath: String? {
        get { defaults.string(forKey: "notesRoot") }
        set { defaults.set(newValue, forKey: "notesRoot") }
    }
}
