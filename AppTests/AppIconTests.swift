import AppKit
import XCTest

/// 0.1.11 shipped with no icon, so the Dock drew macOS's blank grid (M39.30).
final class AppIconTests: XCTestCase {
    func testTheAppNamesItsIcon() {
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "CFBundleIconName") as? String, "AppIcon")
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "CFBundleIconFile") as? String, "AppIcon")
        XCTAssertNotNil(Bundle.main.url(forResource: "Assets", withExtension: "car"))
    }

    func testTheIconIsTheLimeMarkOnBlack() throws {
        let file = try XCTUnwrap(Bundle.main.url(forResource: "AppIcon", withExtension: "icns"))
        let image = try XCTUnwrap(NSImage(contentsOf: file))
        let side = 128
        let bitmap = try XCTUnwrap(NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: side, pixelsHigh: side, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0))
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
        image.draw(in: NSRect(x: 0, y: 0, width: side, height: side))
        NSGraphicsContext.restoreGraphicsState()

        var lime = 0
        var black = 0
        for x in 0..<side {
            for y in 0..<side {
                guard let color = bitmap.colorAt(x: x, y: y), color.alphaComponent > 0.9 else { continue }
                let (red, green, blue) = (color.redComponent, color.greenComponent, color.blueComponent)
                if red > 0.7, green > 0.8, blue < 0.55 { lime += 1 }
                if red < 0.2, green < 0.2, blue < 0.2 { black += 1 }
            }
        }
        let area = Double(side * side)
        XCTAssertGreaterThan(Double(lime) / area, 0.06)
        XCTAssertGreaterThan(Double(black) / area, 0.35)
    }
}
