import CoreGraphics
import Foundation

/// A screen's frame and the part of it windows may use, as NSScreen reports them.
struct ScreenGeometry: Equatable, Sendable {
    var frame: CGRect
    var visibleFrame: CGRect
}

enum PanelPosition {
    /// Points the window keeps from each edge of the visible frame.
    static let margin: CGFloat = 8

    /// The window's frame on the screen with the pointer, or the first screen when the pointer is on
    /// none. It lands where `NSWindow.center()` puts a window, as Automic Vault's window does. That is
    /// centered left to right, with a quarter of the free height above it, rounded to the nearest
    /// point, and the rest below. The visible frame already leaves out the menu bar, the notch and the Dock.
    /// The window stays `margin` inside it and shrinks to fit a small screen.
    static func frame(size: CGSize, pointer: CGPoint, screens: [ScreenGeometry]) -> CGRect? {
        guard let screen = screens.first(where: { $0.frame.contains(pointer) }) ?? screens.first else { return nil }
        let visible = screen.visibleFrame
        let width = min(size.width, visible.width - 2 * margin)
        let height = min(size.height, visible.height - 2 * margin)
        let x = (visible.midX - width / 2).rounded(.down)
        let y = visible.maxY - height - ((visible.height - height) / 4).rounded()
        return CGRect(x: x, y: min(max(y, visible.minY + margin), visible.maxY - margin - height), width: width, height: height)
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
