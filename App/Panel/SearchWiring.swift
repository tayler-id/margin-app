import AppKit

/// Connects the search field and the note list to the model: typing searches, results fill the
/// list, selecting a row opens that note, and the list follows the open note. Enter moves into
/// the editor, the Create row and ⌘Enter create a note, and Esc on an empty field closes. A
/// rename that leaves links to the old title asks `askToUpdateLinks` before it changes them.
@MainActor func connectSearch(
    model: AppModel, field: NSSearchField, list: NoteListController, folders: FolderColumn? = nil,
    focusEditor: @escaping @MainActor () async -> Void = {}, closePanel: @escaping @MainActor () -> Void = {},
    askToUpdateLinks: @escaping @MainActor (AppModel.Renamed) async -> Bool = { _ in false },
    noteChanged: @escaping @MainActor () -> Void = {}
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
    list.onCreateFromTemplate = { [weak model] title, template in
        Task {
            await model?.create(title: title, template: template)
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
    folders?.onChoose = { [weak model] folder in
        Task { await model?.setScope(folder) }
    }
    list.onSavedSearch = { [weak model] id in
        Task { await model?.setSavedSearch(id) }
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
        list.snippet = { [weak model] meta, query in
            if let passage = await model?.semanticSnippet(meta.id) { return Snippet(text: passage, highlights: []) }
            return await store?.snippet(meta.id, query: query)
        }
        list.showFolders(model.folders, scope: model.scope, root: model.folder, searches: model.savedSearches, search: model.savedSearch)
        folders?.show(model.folders, scope: model.scope)
        list.pinned = Set(model.pinned)
        list.show(model.results, query: model.query, total: model.notesListed ? model.scopedTotal : nil, problem: model.searchProblem?.words)
        list.follow(model.openNote)
        noteChanged()
    }
    model.onOpened = { [weak list] id in
        list?.follow(id)
        noteChanged()
    }
    model.onResultsChanged?()
}

/// Points the editor header at the open note.
@MainActor func showOpenNote(_ model: AppModel, in panel: PanelController) {
    let note = model.openNote.flatMap { id in model.notes.first { $0.id == id } }
    panel.showHeader(note, pinned: note.map { model.pinned.contains($0.id) } ?? false)
}

/// Connects the editor header. Its menu sits over the open note, so Pin, Rename and Reveal act on
/// that note, which a search can leave different from the selected row. `run` takes the rest.
@MainActor func connectHeader(model: AppModel, panel: PanelController, list: NoteListController, field: NSSearchField, run: @escaping @MainActor (EditorHeader.Action) -> Void) {
    let header = panel.editorHeader
    header.onMode = { [weak model] mode in Task { await model?.setMode(mode) } }
    model.onModeChanged = { [weak header] mode in header?.show(mode: mode) }
    panel.onExpandedChange = { [weak model] expanded in Task { await model?.setPanelExpanded(expanded) } }
    header.onAction = { [weak model, weak panel, weak list, weak field] action in
        guard let model, let id = model.openNote else { return }
        switch action {
        case .pin: Task { await model.togglePin(id) }
        case .reveal: model.reveal(id)
        case .rename:
            guard let note = model.notes.first(where: { $0.id == id }), let field else { return }
            list?.beginRename(note, in: field)
            panel?.focusSearch()
        case .fullScreen: panel?.toggleExpanded()
        case .copyHTML, .share, .export, .print, .help, .trash, .command: run(action)
        }
    }
    header.show(mode: model.mode)
}
