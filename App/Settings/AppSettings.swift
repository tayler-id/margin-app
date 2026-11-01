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

    var notesRootPath: String? {
        get { defaults.string(forKey: "notesRoot") }
        set { defaults.set(newValue, forKey: "notesRoot") }
    }
}
