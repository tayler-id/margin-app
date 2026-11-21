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
        }
    }

    /// The model a run uses and its rates: the saved one when the table prices it, else the default,
    /// so an estimate never guesses at a model the table does not hold.
    func priced(_ saved: String) -> (model: String, rates: AIRates) {
        prices.first { $0.model == saved } ?? prices.first { $0.model == defaultModel } ?? prices[0]
    }
}
