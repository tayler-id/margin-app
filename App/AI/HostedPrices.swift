import Foundation

/// Standard prices in dollars per million tokens, for prompts under 272K tokens, from OpenAI's
/// pricing page read on `pricesDate`. A 30-minute cache write costs 1.25 times input there, as
/// AIRates holds. Kept apart from HostedProviders.swift so make ai-live builds without the log.
extension HostedService {
    static let pricesDate = "2026-11-21"

    var prices: [(model: String, rates: AIRates)] {
        switch self {
        case .openAI: [
            ("gpt-6.2-astra", AIRates(input: 8, output: 40, cacheRead: 0.4)),
            ("gpt-6.2-sol", AIRates(input: 2, output: 10, cacheRead: 0.1)),
            ("gpt-6.1-terra", AIRates(input: 1, output: 5, cacheRead: 0.05)),
            ("gpt-6-luna", AIRates(input: 0.1, output: 0.5, cacheRead: 0.01)),
        ]
        // Google's pricing page, read the same day. Output includes thinking. The cache is implicit
        // and costs nothing to write. Carbon doubles on 2026-12-01, and the table holds December's
        // price, since an estimate errs high rather than low.
        case .gemini: [
            ("gemini-4-hydrogen", AIRates(input: 1.5, output: 7.5, cacheRead: 0.075, cacheWrite: 1.5)),
            ("gemini-4-neon", AIRates(input: 3, output: 15, cacheRead: 0.15, cacheWrite: 3)),
            ("gemini-4-carbon", AIRates(input: 4, output: 20, cacheRead: 0.2, cacheWrite: 4)),
            ("gemini-3.5-flash-lite", AIRates(input: 0.3, output: 2.5, cacheRead: 0.03, cacheWrite: 0.3)),
        ]
        // OpenRouter's model pages, read the same day. It bills the provider's list price, which can
        // differ by the provider it routes to, and takes 5.5% when credits are bought. Each rate is
        // the highest standard one listed, times 1.055. The pages give no cache prices, so a cached
        // read counts at input and a write at 1.25 times it, which errs high.
        case .openRouter: [
            ("anthropic/claude-sonnet-5.5", AIRates(input: 2.11, output: 10.55, cacheRead: 2.11, cacheWrite: 2.6375)),
            ("anthropic/claude-opus-5.5", AIRates(input: 4.22, output: 21.1, cacheRead: 4.22, cacheWrite: 5.275)),
            ("openai/gpt-6.2-astra", AIRates(input: 8.44, output: 42.2, cacheRead: 8.44, cacheWrite: 10.55)),
            ("google/gemini-4-hydrogen", AIRates(input: 1.5825, output: 7.9125, cacheRead: 1.5825, cacheWrite: 1.978125)),
            ("z-ai/glm-5.3-flash", AIRates(input: 0.237375, output: 0.79125, cacheRead: 0.237375, cacheWrite: 0.29671875)),
            ("deepseek/deepseek-v4.1-flash-1017", AIRates(input: 0.633, output: 2.532, cacheRead: 0.633, cacheWrite: 0.79125)),
        ]
        }
    }

    /// The model a run uses and its rates: the saved one when the table prices it, else the default,
    /// so an estimate never guesses at a model the table does not hold.
    func priced(_ saved: String) -> (model: String, rates: AIRates) {
        prices.first { $0.model == saved } ?? prices.first { $0.model == defaultModel } ?? prices[0]
    }
}
