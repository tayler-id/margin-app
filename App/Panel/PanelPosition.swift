import CoreGraphics
import Foundation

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

/// The panel's open and close: a short fade with a 4-point slide, and neither under Reduce Motion.
enum PanelMotion {
    struct Step: Equatable {
        var frame: CGRect
        var alpha: CGFloat
        var duration: TimeInterval
    }

    static let slide: CGFloat = 4

    /// How long a view fades in over (U20).
    static func fade(reduceMotion: Bool) -> TimeInterval { reduceMotion ? 0 : 0.12 }

    /// Where the panel starts before it settles on `frame`: 4 points up and clear.
    static func opening(to frame: CGRect, reduceMotion: Bool) -> Step {
        reduceMotion ? Step(frame: frame, alpha: 1, duration: 0) : Step(frame: frame.offsetBy(dx: 0, dy: slide), alpha: 0, duration: 0.15)
    }

    /// Where the panel goes as it leaves: 4 points up and clear.
    static func closing(from frame: CGRect, reduceMotion: Bool) -> Step {
        reduceMotion ? Step(frame: frame, alpha: 0, duration: 0) : Step(frame: frame.offsetBy(dx: 0, dy: slide), alpha: 0, duration: 0.12)
    }
}
