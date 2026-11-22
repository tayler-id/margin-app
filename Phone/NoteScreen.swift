import SwiftUI

/// Holds the editor's one web view, made at launch and reused for every note, since a cold load is slow.
struct EditorView: UIViewRepresentable {
    let host: EditorHost

    func makeUIView(context: Context) -> UIView { host.container }

    func updateUIView(_ view: UIView, context: Context) {}
}

/// A note open in the bundled page, with a bar for headings, lists, tasks and links (M37.4).
struct NoteScreen: View {
    let note: NoteMeta
    let model: PhoneModel
    let editor: PhoneEditor

    var body: some View {
        EditorView(host: editor.host)
            .navigationTitle(note.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItemGroup(placement: .bottomBar) {
                    Button("Heading", systemImage: "textformat.size") { run(.heading) }
                    Spacer()
                    Button("List", systemImage: "list.bullet") { run(.list) }
                    Spacer()
                    Button("Task", systemImage: "checklist") { run(.task) }
                    Spacer()
                    Button("Link", systemImage: "link") { run(.link) }
                }
            }
            .task { try? await model.show(note, in: editor) }
            .onDisappear { Task { _ = await editor.flush() } }
    }

    private func run(_ action: PhoneEditor.Action) {
        Task { try? await editor.run(action) }
    }
}
