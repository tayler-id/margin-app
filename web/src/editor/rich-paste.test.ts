// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { dataImageNotice, htmlToMarkdown } from "./rich-paste";

// M7-P3-3: an image copied with a slide or an email body can come as megabytes of data in its src.
test("a pasted image that is only a data URL leaves its description and no data in the note, and says so", () => {
  const html = '<p>Slide <strong>one</strong> <img src="data:image/png;base64,iVBORw0KGgo=" alt="chart"></p>';
  expect(htmlToMarkdown(html)).toBe("Slide **one** chart");
  expect(dataImageNotice(html)).toBe("Margin left out 1 pasted image that came as data with no file.");
  expect(dataImageNotice('<p><img src="data:a"><img src="data:b"></p>')).toBe("Margin left out 2 pasted images that came as data with no file.");
  expect(dataImageNotice('<p><img src="https://x.test/a.png" alt="a"></p>')).toBeNull();
  expect(htmlToMarkdown('<p>See <strong>it</strong> <img src="https://x.test/a.png" alt="a"></p>')).toBe("See **it** ![a](https://x.test/a.png)");
});
