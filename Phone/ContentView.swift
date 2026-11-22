import SwiftUI
import UniformTypeIdentifiers

/// The phone's first screen: the notes folder's list with a search, or a way to pick the folder (M37.3).
struct ContentView: View {
    @State var model: PhoneModel
    let editor: PhoneEditor
    let ai: PhoneAI
    @State private var picking = false
    @State private var query = ""
    @State private var path: [NoteMeta] = []
    @State private var setting = false
    @Environment(\.scenePhase) private var phase

    var body: some View {
        NavigationStack(path: $path) {
            Group {
                if model.folderName == nil {
                    ContentUnavailableView {
                        Label("No notes folder", systemImage: "folder")
                    } description: {
                        Text("Choose the folder that holds your notes, such as one in iCloud Drive.")
                    } actions: {
                        Button("Choose Notes Folder") { picking = true }
                    }
                } else {
                    List(model.shown) { note in
                        NavigationLink(value: note) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(note.title)
                                if !note.folder.isEmpty {
                                    Text(note.folder).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                    .navigationDestination(for: NoteMeta.self) { note in
                        NoteScreen(note: note, model: model, editor: editor, ai: ai)
                    }
                    .searchable(text: $query, prompt: "Search notes")
                    .onChange(of: query) { _, text in
                        Task { await model.search(text) }
                    }
                }
            }
            .navigationTitle(model.folderName ?? "Margin")
            .toolbar {
                if model.folderName != nil {
                    Button("Folder", systemImage: "folder") { picking = true }
                }
                Button("Settings", systemImage: "gearshape") { setting = true }
            }
            .sheet(isPresented: $setting) { SettingsScreen(editor: editor, ai: ai) }
            .fileImporter(isPresented: $picking, allowedContentTypes: [.folder]) { result in
                guard case .success(let folder) = result else { return }
                Task { await model.pick(folder) }
            }
            .alert("Folder Not Opened", isPresented: Binding(get: { model.problem != nil }, set: { if !$0 { model.clearProblem() } })) {
                Button("OK") {}
            } message: {
                Text(model.problem ?? "")
            }
            // Another folder's notes start at its list, with no search (M37.F2).
            .onChange(of: model.openings) { before, _ in
                guard before > 0 else { return }
                query = ""
                path = []
            }
        }
        .task {
            await model.start()
            #if DEBUG
            if let note = model.launchNote { path = [note] }
            // `make phone-shot SETTINGS=1` shows the settings.
            if UserDefaults.standard.bool(forKey: "MarginPhoneOpenSettings") { setting = true }
            #endif
        }
        // Leaving the app saves what the page holds, as leaving a note does.
        .onChange(of: phase) { _, now in
            if now != .active { Task { await editor.leaveApp() } }
        }
    }
}
