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
    let ai: PhoneAI
    @State private var opened = false
    /// Why the note has not opened, such as that iCloud is still sending it.
    @State private var waiting: String?
    /// Why the note could not open, such as that the note before it could not be saved (M37.F1).
    @State private var failed: String?

    var body: some View {
        EditorView(host: editor.host)
            .navigationTitle(note.title)
            .navigationBarTitleDisplayMode(.inline)
            // A bar in the bottom safe area rides above the keyboard, where a bottom toolbar stays under it (M37.F1).
            .safeAreaInset(edge: .bottom, spacing: 0) {
                HStack {
                    Button("Heading", systemImage: "textformat.size") { run(.heading) }
                    Spacer()
                    Button("List", systemImage: "list.bullet") { run(.list) }
                    Spacer()
                    Button("Task", systemImage: "checklist") { run(.task) }
                    Spacer()
                    Button("Link", systemImage: "link") { run(.link) }
                    // The phone has no ⌘J, so the bar opens the page's AI list while AI is on (M37.8).
                    if ai.isOn {
                        Spacer()
                        Button("AI", systemImage: "sparkles") { Task { try? await editor.openAI() } }
                    }
                }
                .labelStyle(.iconOnly)
                .foregroundStyle(.primary)
                .padding(.horizontal, 24)
                .padding(.vertical, 10)
                .background(.bar)
                .overlay(alignment: .top) { Divider() }
            }
            .overlay {
                if let failed {
                    ContentUnavailableView("Not Opened", systemImage: "exclamationmark.triangle", description: Text(failed))
                        .background(.background)
                } else if let waiting {
                    ContentUnavailableView("Downloading", systemImage: "icloud.and.arrow.down", description: Text(waiting))
                        .background(.background)
                }
            }
            // Tries again at each change in the folder until the note has arrived and opened.
            .task(id: model.revision) {
                guard !opened else { return }
                do {
                    if try await model.show(note, in: editor) {
                        opened = true
                        waiting = nil
                    } else {
                        waiting = model.notice
                    }
                } catch {
                    failed = error.localizedDescription
                }
            }
            .onDisappear { Task { _ = await editor.flush() } }
    }

    private func run(_ action: PhoneEditor.Action) {
        Task { try? await editor.run(action) }
    }
}
