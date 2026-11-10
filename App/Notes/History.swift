import Foundation

/// The notes opened this session, for ⌘[ and ⌘] (M16.5). Opening a note puts the one left on the
/// back stack and clears the forward stack, as a browser does; going back or forward moves the
/// current note to the other stack. The back stack keeps the last 100.
struct History: Equatable, Sendable {
    private(set) var back: [NoteID] = []
    private(set) var forward: [NoteID] = []
    private static let limit = 100

    mutating func opened(_ id: NoteID, from current: NoteID?) {
        guard let current, current != id else { return }
        back.append(current)
        if back.count > Self.limit { back.removeFirst(back.count - Self.limit) }
        forward = []
    }

    mutating func goBack(from current: NoteID?) -> NoteID? {
        guard let target = back.popLast() else { return nil }
        if let current { forward.append(current) }
        return target
    }

    mutating func goForward(from current: NoteID?) -> NoteID? {
        guard let target = forward.popLast() else { return nil }
        if let current { back.append(current) }
        return target
    }

    /// Notes that left the folder leave both stacks.
    mutating func forget(_ gone: Set<NoteID>) {
        back.removeAll(where: gone.contains)
        forward.removeAll(where: gone.contains)
    }

    /// A renamed or moved note keeps its place under its new path.
    mutating func moved(_ old: NoteID, to new: NoteID) {
        back = back.map { $0 == old ? new : $0 }
        forward = forward.map { $0 == old ? new : $0 }
    }
}
