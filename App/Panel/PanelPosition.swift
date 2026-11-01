import CoreGraphics

/// A screen's frame and the part of it windows may use, as NSScreen reports them.
struct ScreenGeometry: Equatable, Sendable {
    var frame: CGRect
    var visibleFrame: CGRect
}

enum PanelPosition {
    /// Points between the menu bar and the panel's top edge.
    static let gap: CGFloat = 4
    /// Points the panel keeps from the visible frame's other edges.
    static let margin: CGFloat = 8

    /// The panel's frame. It opens on the screen that holds the status item, centered on the item,
    /// or, when no item is on screen, as after the hotkey, centered on the screen with the pointer.
    /// Its top edge sits `gap` under the menu bar, it stays `margin` inside the visible frame, which
    /// already leaves out the menu bar, the notch and the Dock, and it shrinks to fit a small screen.
    static func frame(size: CGSize, anchor: CGRect?, pointer: CGPoint, screens: [ScreenGeometry]) -> CGRect? {
        let anchored = anchor.flatMap { item in screens.first { $0.frame.contains(CGPoint(x: item.midX, y: item.midY)) } }
        guard let screen = anchored ?? screens.first(where: { $0.frame.contains(pointer) }) ?? screens.first else { return nil }
        let visible = screen.visibleFrame
        let width = min(size.width, visible.width - 2 * margin)
        let height = min(size.height, visible.height - gap - margin)
        let center = anchored != nil ? anchor?.midX ?? visible.midX : visible.midX
        let x = min(max(center - width / 2, visible.minX + margin), visible.maxX - margin - width)
        return CGRect(x: x, y: visible.maxY - gap - height, width: width, height: height)
    }
}
