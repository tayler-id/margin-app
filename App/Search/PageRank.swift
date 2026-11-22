import Foundation

/// Personalized PageRank (HippoRAG's ranking step, D42) over a graph given as each node's
/// neighbours. A walk restarts at the seeds, weighted as given, with probability 1 - damping at each
/// step, so a node's score is how often a walk from the best hits stands on it. A node with no
/// neighbours sends its score back to the seeds. Fixed iterations keep the scores the same on every run.
enum PageRank {
    static func personalized<Key: Hashable>(_ graph: [Key: Set<Key>], seeds: [Key: Double], damping: Double = 0.85, iterations: Int = 100) -> [Key: Double] {
        let total = seeds.values.reduce(0, +)
        guard total > 0 else { return [:] }
        let nodes = Set(graph.keys).union(graph.values.flatMap { $0 }).union(seeds.keys)
        let restart = Dictionary(uniqueKeysWithValues: nodes.map { ($0, (seeds[$0] ?? 0) / total) })
        var rank = restart
        for _ in 0..<iterations {
            var next = restart.mapValues { (1 - damping) * $0 }
            for node in nodes {
                let score = damping * (rank[node] ?? 0)
                let out = graph[node] ?? []
                if out.isEmpty {
                    for (seed, weight) in restart where weight > 0 { next[seed, default: 0] += score * weight }
                } else {
                    let share = score / Double(out.count)
                    for neighbour in out { next[neighbour, default: 0] += share }
                }
            }
            rank = next
        }
        return rank
    }
}
