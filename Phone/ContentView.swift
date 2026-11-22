import SwiftUI
import UniformTypeIdentifiers

/// The phone's first screen: the notes folder's list with a search, or a way to pick the folder (M37.3).
struct ContentView: View {
    @State var model: PhoneModel
    @State private var picking = false
    @State private var query = ""

    var body: some View {
        NavigationStack {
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
                        VStack(alignment: .leading, spacing: 2) {
                            Text(note.title)
                            if !note.folder.isEmpty {
                                Text(note.folder).font(.caption).foregroundStyle(.secondary)
                            }
                        }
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
            }
            .fileImporter(isPresented: $picking, allowedContentTypes: [.folder]) { result in
                guard case .success(let folder) = result else { return }
                Task { try? await model.pick(folder) }
            }
        }
        .task { await model.start() }
    }
}
