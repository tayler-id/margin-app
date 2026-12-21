import Darwin
import Foundation
import NaturalLanguage

/// Measures whether NLContextualEmbedding finds passages exact search misses, and what it costs.
/// Usage: run <corpus folder> <notes to embed>

func footprintMB() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
    let status = withUnsafeMutablePointer(to: &info) {
        $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) }
    }
    return status == KERN_SUCCESS ? Double(info.phys_footprint) / 1_048_576 : -1
}

func embed(_ text: String, _ model: NLContextualEmbedding) throws -> [Float] {
    let result = try model.embeddingResult(for: text, language: .english)
    var sum = [Double](repeating: 0, count: model.dimension)
    var tokens = 0
    result.enumerateTokenVectors(in: text.startIndex..<text.endIndex) { vector, _ in
        for (at, value) in vector.enumerated() { sum[at] += value }
        tokens += 1
        return true
    }
    let scale = tokens == 0 ? 1 : Double(tokens)
    let mean = sum.map { Float($0 / scale) }
    let length = sqrt(mean.reduce(0) { $0 + $1 * $1 })
    return length == 0 ? mean : mean.map { $0 / length }
}

func dot(_ a: [Float], _ b: [Float]) -> Float {
    var total: Float = 0
    for at in a.indices { total += a[at] * b[at] }
    return total
}

/// Each query shares no content word with the passage it should find, so exact search cannot reach it.
let passages = [
    "Pricing tiers start at nine dollars a month, and the team plan is twenty nine.",
    "The bridge can drop a message when the page reloads, so native retries once.",
    "We moved the standup to Tuesday mornings because Friday attendance fell.",
    "Backups run nightly to the second disk and keep thirty days of history.",
    "The new hire starts in March and will sit with the support group.",
    "Our largest customer asked for single sign-on before renewing the contract.",
    "The kitchen renovation needs a plumber before the tiles go in.",
    "Flights to Lisbon are cheapest if we leave on a Wednesday in October.",
    "My doctor said to cut back on coffee and walk thirty minutes each day.",
    "The garden needs mulch in spring, and the roses want pruning in winter.",
    "Revenue grew eleven percent last quarter, mostly from annual plans.",
    "A memory leak in the image cache crashed the app after long sessions.",
]
let queries: [(String, Int)] = [
    ("how much does it cost", 0),
    ("lost updates between the web view and the app", 1),
    ("when is our weekly meeting", 2),
    ("how do we protect against data loss", 3),
    ("onboarding a colleague", 4),
    ("what does our biggest client require", 5),
    ("home repair contractor", 6),
    ("cheap travel to Portugal", 7),
    ("health advice", 8),
    ("yard work schedule", 9),
    ("how did sales do", 10),
    ("why did the program run out of RAM", 11),
]
let common: Set<String> = ["the", "and", "for", "are", "was", "does", "what", "when", "how", "did", "why", "our", "its", "out", "run", "who"]

func terms(_ text: String) -> Set<String> {
    Set(text.lowercased().split { !$0.isLetter }.map(String.init).filter { $0.count >= 3 && !common.contains($0) })
}

@main struct Spike {
    static func main() async throws {
        let arguments = CommandLine.arguments
        guard let model = NLContextualEmbedding(language: .english) else { print("no English model on this Mac"); exit(1) }
        print("model \(model.modelIdentifier), dimension \(model.dimension), max sequence \(model.maximumSequenceLength), assets on this Mac: \(model.hasAvailableAssets)")
        if !model.hasAvailableAssets {
            print("assets missing, asking the system for them")
            let result = try await model.requestAssets()
            print("request result \(result.rawValue), available now: \(model.hasAvailableAssets)")
            if !model.hasAvailableAssets { exit(2) }
        }
        let before = footprintMB()
        var start = Date()
        try model.load()
        print(String(format: "load %.0f ms", Date().timeIntervalSince(start) * 1000))
        let vectors = try passages.map { try embed($0, model) }
        let loaded = footprintMB()
        print(String(format: "footprint before %.1f MB, loaded and warm %.1f MB, model adds %.1f MB", before, loaded, loaded - before))

        var exactTop = 0, top1 = 0, top3 = 0
        for (query, wanted) in queries {
            if !terms(query).isDisjoint(with: terms(passages[wanted])) { exactTop += 1 }
            let vector = try embed(query, model)
            let ranked = vectors.indices.sorted { dot(vector, vectors[$0]) > dot(vector, vectors[$1]) }
            let place = ranked.firstIndex(of: wanted) ?? -1
            if place == 0 { top1 += 1 }
            if place < 3 { top3 += 1 }
            print("  rank \(place + 1) of \(passages.count): \(query)")
        }
        print("of \(queries.count) paraphrased queries: exact search reaches \(exactTop), semantic top 1 \(top1), semantic top 3 \(top3)")

        guard arguments.count >= 3, let limit = Int(arguments[2]) else { return }
        let folder = URL(fileURLWithPath: arguments[1])
        let enumerator = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: nil)
        var files: [URL] = []
        while let url = enumerator?.nextObject() as? URL { if url.pathExtension == "md" { files.append(url) } }
        files.sort { $0.path < $1.path }
        print("corpus \(files.count) notes, embedding \(min(limit, files.count))")
        start = Date()
        var index: [[Float]] = []
        for file in files.prefix(limit) {
            guard let text = try? String(contentsOf: file, encoding: .utf8) else { continue }
            // Without a pool each result stays alive until main returns, and the footprint reads as the model's.
            try autoreleasepool { index.append(try embed(String(text.prefix(2000)), model)) }
        }
        let spent = Date().timeIntervalSince(start)
        print(String(format: "embedded %d notes in %.1f s, %.1f ms a note, so 5,000 notes take %.0f s", index.count, spent, spent * 1000 / Double(index.count), spent / Double(index.count) * 5000))
        print(String(format: "footprint with the index %.1f MB", footprintMB()))
        print(String(format: "index of 5,000 notes as Float32: %.1f MB on disk or in memory", Double(5000 * model.dimension * 4) / 1_048_576))
        var among1 = 0, among3 = 0, among10 = 0
        for (query, wanted) in queries {
            let vector = try embed(query, model)
            let target = dot(vector, vectors[wanted])
            let ahead = (vectors + index).filter { dot(vector, $0) > target }.count
            if ahead < 1 { among1 += 1 }
            if ahead < 3 { among3 += 1 }
            if ahead < 10 { among10 += 1 }
        }
        print("among \(vectors.count + index.count) notes: wanted passage in top 1 for \(among1), top 3 for \(among3), top 10 for \(among10), of \(queries.count)")
        let full = (0..<5000).map { index[$0 % index.count] }
        var times: [Double] = []
        for (query, _) in queries {
            let begin = Date()
            let vector = try embed(query, model)
            _ = full.map { dot(vector, $0) }.max()
            times.append(Date().timeIntervalSince(begin) * 1000)
        }
        times.sort()
        print(String(format: "query over 5,000 vectors: median %.1f ms, worst %.1f ms", times[times.count / 2], times.last ?? 0))
    }
}
