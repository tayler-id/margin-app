import AppKit

/// The ⌘Z steps for notes moved to the Trash, each under a target of its own, so Undo in one
/// note's toast takes that note's step away and leaves the others (M3-P3-3).
@MainActor final class TrashUndo {
    private final class Step {}
    private var steps: [NoteID: Step] = [:]

    func register(_ trashed: AppModel.Trashed, on manager: UndoManager?, restore: @escaping @MainActor (AppModel.Trashed) -> Void) {
        let step = Step()
        steps[trashed.id] = step
        manager?.registerUndo(withTarget: step) { [weak self] _ in
            MainActor.assumeIsolated {
                self?.steps[trashed.id] = nil
                restore(trashed)
            }
        }
        manager?.setActionName("Move to Trash")
    }

    /// Takes away the step for a note Undo in its toast brought back.
    func drop(_ trashed: AppModel.Trashed, from manager: UndoManager?) {
        guard let step = steps.removeValue(forKey: trashed.id) else { return }
        manager?.removeAllActions(withTarget: step)
    }
}
