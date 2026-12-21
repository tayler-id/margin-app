// @vitest-environment happy-dom
import { expect, test } from "vitest";
import { fromHeading, noteLink } from "./link-preview";

const plan = "# Plan\n\nIntro.\n\n## Light\n\nBright.\n\n### Shade\n\nDim.\n\n## Dark\n\nNight.\n";

test("a heading's section runs to the next heading of its level or above, and no heading gives the whole note", () => {
  expect(fromHeading(plan, "Light")).toBe("## Light\n\nBright.\n\n### Shade\n\nDim.\n");
  expect(fromHeading(plan, "shade")).toBe("### Shade\n\nDim.\n");
  expect(fromHeading(plan, "Dark")).toBe("## Dark\n\nNight.\n");
  expect(fromHeading(plan, undefined)).toBe(plan);
  expect(fromHeading(plan, "Missing")).toBe(plan);
});

test("a Markdown link's fragment finds its heading by the heading's slug", () => {
  expect(fromHeading("# A\n\n## Light and Shade!\n\nx\n", "light-and-shade")).toBe("## Light and Shade!\n\nx\n");
  expect(fromHeading("# A\n\n```\n## not a heading\n```\n\n## Real\n\ny\n", "not a heading")).toBe("# A\n\n```\n## not a heading\n```\n\n## Real\n\ny\n");
  expect(fromHeading("# A\n\n## Light & Shade\n\nz\n", "Light & Shade")).toBe("## Light & Shade\n\nz\n");
  expect(fromHeading("# A\n\n## Light ##\n\nq\n", "light")).toBe("## Light ##\n\nq\n");
});

test("a wikilink and a link with no scheme name notes, and a web or mail address names none", () => {
  expect(noteLink({ type: "openWikiLink", target: "Plan#Light", create: true })).toEqual({ wikilink: true, target: "Plan#Light" });
  expect(noteLink({ type: "openLink", href: "../Plan.md#light" })).toEqual({ wikilink: false, target: "../Plan.md#light" });
  expect(noteLink({ type: "openLink", href: "https://example.com/Plan.md" })).toBeNull();
  expect(noteLink({ type: "openLink", href: "mailto:a@b.co" })).toBeNull();
  expect(noteLink(null)).toBeNull();
});
