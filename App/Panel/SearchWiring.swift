import AppKit

/// Connects the search field and the note list to the model: typing searches, results fill the
/// list, selecting a row opens that note, and the list follows the open note.
@MainActor func connectSearch(model: AppModel, field: NSSearchField, list: NoteListController) {
    field.sendsSearchStringImmediately = true
    field.target = list
    field.action = #selector(NoteListController.searchChanged(_:))
    list.onSearch = { [weak model] text in
        Task { await model?.search(text) }
    }
    list.onSelect = { [weak model] id in
        Task { await model?.open(id) }
    }
    model.onResultsChanged = { [weak model, weak list] in
        guard let model, let list else { return }
        let store = model.store
        list.snippet = { meta, query in await store?.snippet(meta.id, query: query) }
        list.show(model.results, query: model.query)
        list.select(model.openNote)
    }
    model.onOpened = { [weak list] id in list?.select(id) }
    model.onResultsChanged?()
}
