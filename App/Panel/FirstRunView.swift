import AppKit

/// Asks for the notes folder inside the panel on first run, suggesting ~/Documents/Margin.
final class FirstRunView: NSView {
    init(suggested: URL, onUseSuggested: @escaping () -> Void, onChoose: @escaping () -> Void) {
        super.init(frame: .zero)
        let shown = (suggested.path as NSString).abbreviatingWithTildeInPath

        let title = NSTextField(labelWithString: "Where should your notes live?")
        title.font = .systemFont(ofSize: 17, weight: .semibold)
        let body = NSTextField(wrappingLabelWithString: "Each note is a Markdown file in this folder, so other editors, git and iCloud Drive see the same files.")
        body.textColor = .secondaryLabelColor
        body.preferredMaxLayoutWidth = 420
        let useSuggested = NSButton(title: "Use \(shown)", target: nil, action: nil)
        let choose = NSButton(title: "Choose Folder…", target: nil, action: nil)
        useSuggested.setAccessibilityIdentifier("UseSuggestedFolder")
        choose.setAccessibilityIdentifier("ChooseFolder")
        actions = [ObjectIdentifier(useSuggested): onUseSuggested, ObjectIdentifier(choose): onChoose]
        for button in [useSuggested, choose] {
            button.bezelStyle = .push
            button.target = self
            button.action = #selector(pressed(_:))
        }

        let buttons = NSStackView(views: [useSuggested, choose])
        buttons.spacing = 8
        problem.preferredMaxLayoutWidth = 420
        problem.setAccessibilityIdentifier("FolderProblem")
        let glyph = NSImageView(image: NSImage(systemSymbolName: "exclamationmark.triangle", accessibilityDescription: "Problem") ?? NSImage())
        glyph.contentTintColor = .labelColor
        problemRow.setViews([glyph, problem], in: .leading)
        problemRow.alignment = .firstBaseline
        problemRow.spacing = 6
        problemRow.isHidden = true
        let stack = NSStackView(views: [title, body, buttons, problemRow])
        stack.orientation = .vertical
        stack.alignment = .leading
        stack.spacing = 12
        stack.setCustomSpacing(20, after: body)
        stack.translatesAutoresizingMaskIntoConstraints = false
        addSubview(stack)
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 32),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: trailingAnchor, constant: -32),
            stack.topAnchor.constraint(equalTo: topAnchor, constant: 28),
        ])
        setAccessibilityIdentifier("FirstRun")
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    private let problem = NSTextField(wrappingLabelWithString: "")
    private let problemRow = NSStackView()

    /// Shows why the folder just chosen cannot be used.
    func show(problem sentence: String) {
        problem.stringValue = sentence
        problemRow.isHidden = false
    }

    private var actions: [ObjectIdentifier: () -> Void] = [:]

    @objc private func pressed(_ sender: NSButton) {
        actions[ObjectIdentifier(sender)]?()
    }
}
