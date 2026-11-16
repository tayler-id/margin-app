import SwiftUI

/// Settings' Menus pane (M24.601): the selection popover's buttons, each shown or hidden by its
/// checkbox and moved by Move Up and Move Down, so no one needs a drag to arrange them.
struct MenusPane: View {
    let model: SettingsModel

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
        }
        .formStyle(.grouped)
        .frame(height: 560)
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
