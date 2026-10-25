import Foundation

/// UserDefaults-backed settings. Each key is spelled once, here.
@MainActor final class AppSettings {
    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    var notesRootPath: String? {
        get { defaults.string(forKey: "notesRoot") }
        set { defaults.set(newValue, forKey: "notesRoot") }
    }
}
