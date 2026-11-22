import SwiftUI

/// M37: Margin on an iPhone, sharing the Mac's note store, index and front matter (D53).
@main
struct MarginPhoneApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView(model: PhoneModel(access: FolderAccess(defaults: .standard)))
        }
    }
}
