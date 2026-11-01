import Foundation

/// UserDefaults-backed settings. Each key is spelled once, here.
@MainActor final class AppSettings {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    /// The editor and preview text size in points, 14 until the user changes it.
    var fontSize: Double {
        get { defaults.object(forKey: "fontSize") as? Double ?? 14 }
        set { defaults.set(newValue, forKey: "fontSize") }
    }

    var notesRootPath: String? {
        get { defaults.string(forKey: "notesRoot") }
        set { defaults.set(newValue, forKey: "notesRoot") }
    }
}
