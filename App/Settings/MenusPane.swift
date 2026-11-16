import SwiftUI

/// Settings' Menus pane: the selection popover's buttons (M24.601) and the editor header's ⋯ menu
/// (M24.602), each item shown or hidden by its checkbox and moved by Move Up and Move Down, so no
/// one needs a drag to arrange them.
struct MenusPane: View {
    let model: SettingsModel
    @State private var adding = false

    var body: some View {
        Form {
            Section {
                ForEach(Array(model.formatBar.enumerated()), id: \.element.id) { index, button in
                    row(index, button)
                }
            } header: {
                Text("Format bar")
            } footer: {
                HStack {
                    Text("The buttons over a selection, in this order.")
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("Restore Defaults") { model.restoreFormatBar() }
                        .accessibilityIdentifier("RestoreFormatBar")
                }
            }
            Section {
                ForEach(Array(model.noteMenu.enumerated()), id: \.element.id) { index, item in
                    menuRow(index, item)
                }
            } header: {
                Text("Note menu")
            } footer: {
                HStack {
                    Text("Move to Trash stays last.")
                        .foregroundStyle(.secondary)
                    Spacer()
                    Button("Add Command…") { adding = true }
                        .accessibilityIdentifier("AddNoteMenuCommand")
                    Button("Restore Defaults") { model.restoreNoteMenu() }
                        .accessibilityIdentifier("RestoreNoteMenu")
                }
            }
        }
        .formStyle(.grouped)
        .frame(height: 560)
        .sheet(isPresented: $adding) { AddCommandSheet(model: model) }
    }

    private func menuRow(_ index: Int, _ item: NoteMenuItem) -> some View {
        let title = NoteMenu.title(of: item.id, commands: model.shortcuts.commands)
        return HStack {
            if NoteMenu.isBuiltIn(item.id) {
                Toggle(title, isOn: Binding(get: { item.shown }, set: { model.setNoteMenuItem(at: index, shown: $0) }))
                    .toggleStyle(.checkbox)
                    .accessibilityIdentifier("NoteMenu-\(item.id)")
            } else {
                Text(title)
                Button("Remove") { model.removeNoteMenuItem(at: index) }
                    .buttonStyle(.borderless)
                    .accessibilityLabel("Remove \(title)")
            }
            Spacer()
            Button { model.moveNoteMenuItem(at: index, by: -1) } label: { Image(systemName: "chevron.up") }
                .buttonStyle(.borderless)
                .disabled(index == 0)
                .help("Move Up")
                .accessibilityLabel("Move \(title) Up")
            Button { model.moveNoteMenuItem(at: index, by: 1) } label: { Image(systemName: "chevron.down") }
                .buttonStyle(.borderless)
                .disabled(index == model.noteMenu.count - 1)
                .help("Move Down")
                .accessibilityLabel("Move \(title) Down")
        }
    }

    private func row(_ index: Int, _ button: FormatBarButton) -> some View {
        let title = FormatBar.title(of: button.id)
        return HStack {
            Toggle(title, isOn: Binding(get: { button.shown }, set: { model.setFormatButton(at: index, shown: $0) }))
                .toggleStyle(.checkbox)
                .accessibilityIdentifier("FormatBar-\(button.id)")
            Spacer()
            Button { model.moveFormatButton(at: index, by: -1) } label: { Image(systemName: "chevron.up") }
                .buttonStyle(.borderless)
                .disabled(index == 0)
                .help("Move Up")
                .accessibilityLabel("Move \(title) Up")
            Button { model.moveFormatButton(at: index, by: 1) } label: { Image(systemName: "chevron.down") }
                .buttonStyle(.borderless)
                .disabled(index == model.formatBar.count - 1)
                .help("Move Down")
                .accessibilityLabel("Move \(title) Down")
        }
    }
}

/// Add Command…: the palette's commands the note menu lacks, found by a filter on their titles.
private struct AddCommandSheet: View {
    let model: SettingsModel
    @State private var filter = ""
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField("Filter commands", text: $filter)
                .textFieldStyle(.roundedBorder)
                .accessibilityIdentifier("AddCommandFilter")
            List(model.commandsToAdd(matching: filter), id: \.id) { command in
                Button {
                    model.addNoteMenuCommand(command.id)
                    dismiss()
                } label: {
                    LabeledContent(command.title, value: command.group)
                }
                .buttonStyle(.plain)
            }
            .frame(height: 320)
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                    .keyboardShortcut(.cancelAction)
            }
        }
        .padding(16)
        .frame(width: 400)
    }
}
