import Foundation

/// Reciprocal rank fusion (Cormack, Clarke and Büttcher, 2009), which M50.6 runs over the keyword,
/// meaning and title lists. Each list adds 1/(k + rank) to an item, rank counted from 1, so an item
/// near the top of several lists beats one at the top of a single list, and no list's own scores,
/// which do not compare, enter it. An item twice in one list counts at its first place.
enum Fusion {
    static func fuse<Key: Hashable>(_ lists: [[Key]], k: Double = 60) -> [Key] {
        var score: [Key: Double] = [:]
        var first: [Key: Int] = [:]
        for list in lists {
            var seen = Set<Key>()
            for (at, key) in list.enumerated() where seen.insert(key).inserted {
                score[key, default: 0] += 1 / (k + Double(at + 1))
                if first[key] == nil { first[key] = first.count }
            }
        }
        return score.keys.sorted { lhs, rhs in
            let (a, b) = (score[lhs] ?? 0, score[rhs] ?? 0)
            return a != b ? a > b : (first[lhs] ?? 0) < (first[rhs] ?? 0)
        }
    }
}
