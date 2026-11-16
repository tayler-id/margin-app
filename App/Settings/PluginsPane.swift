import SwiftUI

/// Settings' Plugins pane (M32.2): the notes folder's plugins, each off until the user turns it on.
struct PluginsPane: View {
    let model: SettingsModel

    var body: some View {
        Form {
            Section {
                if model.plugins.isEmpty {
                    Text("This notes folder has no plugins.")
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("NoPlugins")
                }
                ForEach(model.plugins, id: \.name) { plugin in
                    Toggle(isOn: Binding(get: { model.pluginsOn.contains(plugin.name) }, set: { model.setPlugin(plugin.name, on: $0) })) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(plugin.name)
                            Text(plugin.summary)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .toggleStyle(.switch)
                    .disabled(plugin.problem != nil)
                    .accessibilityIdentifier("Plugin-\(plugin.name)")
                }
                if let problem = model.pluginProblem {
                    Text(problem)
                        .foregroundStyle(.secondary)
                        .accessibilityIdentifier("PluginProblem")
                }
            } header: {
                Text("Plugins")
            } footer: {
                Text("A plugin is a folder in .margin/plugins with a manifest.json. Margin keeps which plugins are on outside the notes folder, so a folder from someone else runs none by itself.")
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .formStyle(.grouped)
    }
}
