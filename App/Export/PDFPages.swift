import CoreGraphics
import Foundation

/// Letter pages for a note's PDF.
enum PDFPages {
    static let page = CGSize(width: 612, height: 792)
    static let margin: CGFloat = 36
    static var content: CGSize { content(margin: margin) }

    /// The page's text area inside `margin` on every side (M24.332).
    static func content(margin: CGFloat) -> CGSize { CGSize(width: page.width - 2 * margin, height: page.height - 2 * margin) }
}
