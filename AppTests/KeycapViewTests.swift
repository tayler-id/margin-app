import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy", keycaps (U2).
@MainActor
final class KeycapViewTests: XCTestCase {
    func testAChordDrawsOneKeycapPerKey() {
        XCTAssertEqual(KeycapView(chord: "⌃⌥N").keys, ["⌃", "⌥", "N"])
        XCTAssertEqual(KeycapView(chord: "⇧⌘G").keys, ["⇧", "⌘", "G"])
        XCTAssertEqual(KeycapView(chord: "↩").keys, ["↩"])
        XCTAssertEqual(KeycapView(chord: "⌘-click").keys, ["⌘", "-click"])
        XCTAssertEqual(KeycapView(chord: "Esc").keys, ["Esc"])
    }

    func testAKeycapIs11PointMediumWithA4PointRadiusAndAHairline() throws {
        let view = KeycapView(chord: "⌘N")
        XCTAssertEqual(view.spacing, 2)
        let caps = view.caps
        XCTAssertEqual(caps.count, 2)
        let cap = try XCTUnwrap(caps.first)
        let font = try XCTUnwrap(cap.label.font)
        XCTAssertEqual(font.pointSize, 11)
        let traits = font.fontDescriptor.object(forKey: .traits) as? [NSFontDescriptor.TraitKey: Any]
        XCTAssertEqual(traits?[.weight] as? CGFloat, NSFont.Weight.medium.rawValue)
        // The label color, so a key holds 4.5 to 1 on a chosen row, as the page's .keycap does (M24.36).
        XCTAssertEqual(cap.label.textColor, .labelColor)
        XCTAssertEqual(cap.layer?.cornerRadius, 4)
        XCTAssertEqual(cap.layer?.borderWidth, 1)
        XCTAssertGreaterThanOrEqual(cap.fittingSize.width, 18, "an 18-point minimum width")
        XCTAssertEqual([cap.padding.top, cap.padding.left, cap.padding.bottom, cap.padding.right], [1, 5, 1, 5])
    }

    func testTheFillIsBlack6PercentInLightAndWhite10PercentInDarkWithASeparatorHairline() throws {
        let cap = try XCTUnwrap(KeycapView(chord: "N").caps.first)
        for (name, white, alpha) in [(NSAppearance.Name.aqua, 0.0, 0.06), (.darkAqua, 1.0, 0.10)] {
            let appearance = try XCTUnwrap(NSAppearance(named: name))
            cap.appearance = appearance
            cap.updateLayer()
            let fill = try XCTUnwrap(cap.layer?.backgroundColor.flatMap { NSColor(cgColor: $0)?.usingColorSpace(.genericGray) })
            XCTAssertEqual(fill.whiteComponent, white, accuracy: 0.001, "\(name)")
            XCTAssertEqual(fill.alphaComponent, alpha, accuracy: 0.001, "\(name)")
            var separator: CGColor?
            appearance.performAsCurrentDrawingAppearance { separator = NSColor.separatorColor.cgColor }
            XCTAssertEqual(cap.layer?.borderColor, separator, "\(name)")
        }
    }
}
