import XCTest
@testable import Margin

final class PerfStatsTests: XCTestCase {
    func testNearestRankPercentiles() {
        let samples = (1...20).map(Double.init).shuffled()
        XCTAssertEqual(PerfStats.percentile(samples, 95), 19)
        XCTAssertEqual(PerfStats.percentile(samples, 50), 10)
        XCTAssertEqual(PerfStats.percentile(samples, 100), 20)
        XCTAssertEqual(PerfStats.percentile([4.5], 95), 4.5)
    }

    func testNoSamplesHasNoPercentile() {
        XCTAssertNil(PerfStats.percentile([], 95))
    }
}
