import Foundation

struct AIRates: Codable, Equatable, Sendable {
    var input: Double
    var output: Double
    var cacheRead: Double
    /// A five-minute cache write costs 1.25 times input on every model here.
    var cacheWrite: Double

    init(input: Double, output: Double, cacheRead: Double) {
        self.input = input
        self.output = output
        self.cacheRead = cacheRead
        cacheWrite = input * 1.25
    }

    /// A provider whose cache costs nothing to write, as Gemini's implicit cache, charges a context at input.
    init(input: Double, output: Double, cacheRead: Double, cacheWrite: Double) {
        self.input = input
        self.output = output
        self.cacheRead = cacheRead
        self.cacheWrite = cacheWrite
    }
}

/// Dollars per million tokens, from the table dated `date`, so a cost is an estimate and says so.
enum AIPrices {
    static let date = "2026-10-06"

    /// Haiku charges more past 100K prompt tokens. The table gives no cache price for it, so reads
    /// count at the input rate, which can only overstate an estimate.
    static func rates(for model: ClaudeModel, promptTokens: Int = 0) -> AIRates {
        switch model {
        case .opus: AIRates(input: 4, output: 20, cacheRead: 0.2)
        case .sonnet: AIRates(input: 2, output: 10, cacheRead: 0.2)
        case .haiku: promptTokens > 100_000 ? AIRates(input: 0.5, output: 2.5, cacheRead: 0.5) : AIRates(input: 0.1, output: 0.5, cacheRead: 0.1)
        }
    }

    /// A hosted provider's cost from its own dated rates (M41.15).
    static func cost(_ usage: AIUsage, rates: AIRates) -> Double {
        (Double(usage.input) * rates.input + Double(usage.output) * rates.output + Double(usage.cacheRead) * rates.cacheRead + Double(usage.cacheWrite) * rates.cacheWrite) / 1_000_000 + Double(usage.webSearches) * searchPrice
    }

    /// Claude's web search, $10 per 1,000 searches, read 2026-11-21 (M41.20).
    static let searchPrice = 0.01

    static func cost(_ usage: AIUsage, model: ClaudeModel) -> Double {
        let rates = rates(for: model, promptTokens: usage.input + usage.cacheRead + usage.cacheWrite)
        return (Double(usage.input) * rates.input + Double(usage.output) * rates.output + Double(usage.cacheRead) * rates.cacheRead + Double(usage.cacheWrite) * rates.cacheWrite) / 1_000_000 + Double(usage.webSearches) * searchPrice
    }
}

/// One run in ai-log.jsonl. It holds no note text, and no reason a provider gave, which could quote one.
struct AILogEntry: Codable, Equatable, Sendable {
    var time: String
    var provider: String
    var model: String?
    var scope: AIScopeKind
    var input: Int
    var output: Int
    var cacheRead: Int
    var cacheWrite: Int
    var cost: Double?
    var finish: AIFinishKind
    /// The counts are Margin's estimate, as for a run stopped before the provider counted it.
    var estimated: Bool?
}

/// What left the Mac, one JSON line a run, in Margin's Application Support folder (SPEC "AI").
struct AILog: Sendable {
    let file: URL?

    static var standardFile: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/ai-log.jsonl")
    }

    func append(_ entry: AILogEntry) {
        guard let file else { return }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys, .withoutEscapingSlashes]
        guard let line = try? encoder.encode(entry) else { return }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !FileManager.default.fileExists(atPath: file.path) { FileManager.default.createFile(atPath: file.path, contents: nil) }
        guard let handle = try? FileHandle(forWritingTo: file) else { return }
        defer { try? handle.close() }
        _ = try? handle.seekToEnd()
        try? handle.write(contentsOf: line + Data("\n".utf8))
    }
}
