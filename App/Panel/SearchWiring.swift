import AppKit

/// Connects the search field and the note list to the model: typing searches, results fill the
/// list, selecting a row opens that note, and the list follows the open note. Enter moves into
/// the editor, the Create row and ⌘Enter create a note, and Esc on an empty field closes. A
/// rename that leaves links to the old title asks `askToUpdateLinks` before it changes them.
@MainActor func connectSearch(
    model: AppModel, field: NSSearchField, list: NoteListController,
    focusEditor: @escaping @MainActor () async -> Void = {}, closePanel: @escaping @MainActor () -> Void = {},
    askToUpdateLinks: @escaping @MainActor (AppModel.Renamed) async -> Bool = { _ in false }
) {
    field.sendsSearchStringImmediately = true
    field.target = list
    field.action = #selector(NoteListController.searchChanged(_:))
    field.delegate = list
    list.onActivate = { [weak model] id in
        Task {
            if model?.openNote != id { await model?.open(id) }
            await focusEditor()
        }
    }
    list.onCreate = { [weak model] title in
        Task {
            await model?.create(title: title)
            await focusEditor()
        }
    }
    list.onClose = closePanel
    list.searchField = field
    list.onRename = { [weak model] id, title in
        Task {
            guard let renamed = await model?.rename(id, to: title) else { return }
            if renamed.links > 0, await askToUpdateLinks(renamed) { await model?.updateLinks(renamed) }
        }
    }
    list.onScope = { [weak model] folder in
        Task { await model?.setScope(folder) }
    }
    list.onSearch = { [weak model] text in
        Task { await model?.search(text) }
    }
    list.onShowFolder = { [weak model] in model?.openNotesFolder() }
    list.onTogglePin = { [weak model] id in Task { await model?.togglePin(id) } }
    list.onReveal = { [weak model] id in model?.reveal(id) }
    list.onCopyWikilink = { [weak model] id in model?.copyWikilink(id) }
    list.onSelect = { [weak model] id in
        Task { await model?.open(id) }
    }
    model.onResultsChanged = { [weak model, weak list] in
        guard let model, let list else { return }
        let store = model.store
        list.snippet = { meta, query in await store?.snippet(meta.id, query: query) }
        list.showFolders(model.folders, scope: model.scope, root: model.folder)
        list.pinned = Set(model.pinned)
        list.show(model.results, query: model.query, total: model.notesListed ? model.scopedTotal : nil)
        list.follow(model.openNote)
    }
    model.onOpened = { [weak list] id in list?.follow(id) }
    model.onResultsChanged?()
}
