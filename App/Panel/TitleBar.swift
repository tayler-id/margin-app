import AppKit

/// The trailing end of the window's title bar (M40.3): the version Margin is, and while Sparkle
/// offers an update, an Update to x.y.z button in Margin's purple. The Help window puts its Open
/// in Browser button in the same place.
@MainActor final class TitleBar: NSObject {
    /// Automic Vault's purple, #9053ED, which the owner pointed to. White text on it is 4.5 to 1,
    /// WCAG AA. Automic Vault's dark-mode purple, #9C62F9, gives white text 3.8 to 1, so both
    /// appearances use this one.
    static let purple = NSColor(srgbRed: 0x90 / 255.0, green: 0x53 / 255.0, blue: 0xED / 255.0, alpha: 1)

    let accessory = NSTitlebarAccessoryViewController()
    let versionLabel = NSTextField(labelWithString: "")
    let updateButton = NSButton()
    /// A click on the button, which opens Sparkle's window.
    var onUpdate: () -> Void = {}
    private var offer: UpdateOffer?
    /// AppKit draws the button's bezel color only while the window is key, and a gray bezel
    /// otherwise, where white text cannot be read (M40.F4).
    private var key = false

    init(window: NSWindow, version: String) {
        versionLabel.stringValue = version.isEmpty ? "" : "Version \(version)"
        versionLabel.font = .systemFont(ofSize: NSFont.smallSystemFontSize)
        versionLabel.textColor = .secondaryLabelColor
        versionLabel.setAccessibilityIdentifier("VersionLabel")
        updateButton.bezelStyle = .push
        updateButton.controlSize = .small
        updateButton.bezelColor = Self.purple
        updateButton.isHidden = true
        updateButton.setAccessibilityIdentifier("UpdateButton")
        let row = NSStackView(views: [versionLabel, updateButton])
        row.orientation = .horizontal
        row.spacing = 10
        row.alignment = .centerY
        row.edgeInsets = NSEdgeInsets(top: 0, left: 8, bottom: 0, right: 10)
        row.frame = NSRect(x: 0, y: 0, width: row.fittingSize.width, height: 28)
        accessory.layoutAttribute = .trailing
        accessory.view = row
        super.init()
        updateButton.target = self
        updateButton.action = #selector(updateClicked)
        window.addTitlebarAccessoryViewController(accessory)
        key = window.isKeyWindow
        NotificationCenter.default.addObserver(self, selector: #selector(becameKey), name: NSWindow.didBecomeKeyNotification, object: window)
        NotificationCenter.default.addObserver(self, selector: #selector(resignedKey), name: NSWindow.didResignKeyNotification, object: window)
    }

    /// Shows the button for `offer`, or hides it when no update waits.
    func show(_ offer: UpdateOffer?) {
        self.offer = offer
        paint()
        if let offer { updateButton.setAccessibilityLabel(offer.title) }
        updateButton.isHidden = offer == nil
        if let row = accessory.view as? NSStackView {
            row.frame.size.width = row.fittingSize.width
        }
    }

    /// White on the purple while the window is key, and the label color on AppKit's gray otherwise.
    private func paint() {
        guard let offer else { return }
        updateButton.attributedTitle = NSAttributedString(string: offer.title, attributes: [
            .foregroundColor: key ? NSColor.white : NSColor.labelColor,
            .font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize, weight: .semibold),
        ])
    }

    @objc private func becameKey() {
        key = true
        paint()
    }

    @objc private func resignedKey() {
        key = false
        paint()
    }

    @objc private func updateClicked() {
        onUpdate()
    }
}
