import Foundation

/// A command that names its own model (M41.19, D37): a saved command in its front matter, or a
/// built-in one in `.margin/ai.json`'s `models`. A name the chosen provider does not offer runs as
/// that provider's default.
enum CommandModels {
    /// Whether the chosen provider offers the model: one of Claude's three, a hosted provider's dated
    /// table, or any name for a server on this Mac, which lists its own. The on-device model takes none.
    static func offers(_ model: String, choice: AIChoice) -> Bool {
        switch choice {
        case .claude: ClaudeModel(rawValue: model) != nil
        case .openAI, .gemini, .openRouter: choice.hosted?.prices.contains { $0.model == model } ?? false
        case .local: !model.isEmpty
        case .off, .onDevice: false
        }
    }

    /// The model a command names, its saved file's first, when the chosen provider offers it.
    static func named(_ command: String, saved: AISavedCommand?, workspace: AIWorkspace, choice: AIChoice) -> String? {
        guard let name = saved?.model ?? workspace.models[command], offers(name, choice: choice) else { return nil }
        return name
    }

    /// The named model's dated rates. A model on this Mac costs nothing and has none.
    static func rates(for model: String, choice: AIChoice) -> AIRates? {
        switch choice {
        case .claude: ClaudeModel(rawValue: model).map { AIPrices.rates(for: $0) }
        case .openAI, .gemini, .openRouter: choice.hosted?.prices.first { $0.model == model }?.rates
        case .local, .off, .onDevice: nil
        }
    }

    /// Each command whose named model the chosen provider offers, with its rates: saved commands first,
    /// then built-in ones by id.
    static func table(saved: [AISavedCommand], workspace: AIWorkspace, choice: AIChoice) -> [CommandModel] {
        let savedIDs = Set(saved.map(\.id))
        let commands = saved.map { ($0.id, Optional($0)) } + workspace.models.keys.sorted().filter { !savedIDs.contains($0) }.map { ($0, AISavedCommand?.none) }
        return commands.compactMap { command, file in
            guard let model = named(command, saved: file, workspace: workspace, choice: choice), let rates = rates(for: model, choice: choice) else { return nil }
            return CommandModel(command: command, model: model, rates: rates)
        }
    }
}
