import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M17.4: with Increase Contrast on, the quiet parts of the editor reach 4.5 to 1 against its surface:
// hairlines, dimmed syntax marks, the bullets and checkboxes that stand in for hidden syntax,
// keycaps, and the answer column. A currency line with no rate on the page shows its reason in the
// tertiary label color, as web/e2e/answers.spec.ts reads.

const id = "Plan.md";
const text = ["# Plan", "", "- one", "- [ ] task", "", "---", "", "> quote", "", "```calc", "Rent 1,850", "30 EUR to AED", "```", "", "End."].join("\n");
const settings = { profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true };

/** The editor's solid surface, which native draws behind the page: NSColor.textBackgroundColor in each appearance. */
const surfaces = { light: [255, 255, 255], dark: [30, 30, 30] } as const;

type Scheme = keyof typeof surfaces;

/** Opens the note and gives the heading mark, read while the caret is on the heading's line, where the mark shows. */
async function open(page: Page, scheme: Scheme, contrast: "more" | "no-preference"): Promise<Part> {
  await page.emulateMedia({ colorScheme: scheme, contrast });
  await openEditorPage(page);
  await receive(page, { type: "setSettings", settings });
  // The caret sits on the heading, so its # mark shows, and every other line draws its stand-ins.
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all", selection: { anchor: 3, head: 3 } });
  await page.locator(".cm-content").focus();
  await expect(page.locator(".cm-answer").first()).toBeVisible();
  const mark = await part(page, ".cm-heading-mark", "color", "text");
  // The slash menu shows keycaps beside the rows that have keys.
  await page.keyboard.press("Meta+ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/");
  await expect(page.locator(".keycap").first()).toBeVisible();
  return mark;
}

interface Part {
  /** The part's own color: a text color, an edge or a fill. */
  readonly color: string;
  /** The fills behind it on the page, outermost first. Most are transparent. */
  readonly behind: readonly string[];
}

/**
 * How one part is drawn, as the browser computed it (M17.F4). Text sits on its own element's fill and
 * its ancestors'. An edge or a rule sits on its ancestors' alone.
 */
const part = (page: Page, selector: string, property: string, kind: "text" | "edge"): Promise<Part> =>
  page.evaluate(
    ([chosen, read, sort]) => {
      const element = document.querySelector(chosen ?? "");
      if (element === null) throw new Error(`nothing on the page matches ${chosen}`);
      const behind: string[] = [];
      for (let node: Element | null = sort === "text" ? element : element.parentElement; node !== null; node = node.parentElement) {
        behind.unshift(getComputedStyle(node).backgroundColor);
      }
      return { color: getComputedStyle(element).getPropertyValue(read ?? ""), behind };
    },
    [selector, property, kind],
  );

/** The parts the box names, each with what is behind it. The slash menu is open, so its keycaps are on its surface. */
async function drawn(page: Page): Promise<Record<string, Part>> {
  return {
    bullet: await part(page, ".cm-bullet", "color", "text"),
    "checkbox edge": await part(page, ".cm-task-box", "border-top-color", "edge"),
    rule: await part(page, ".cm-rule", "background-color", "edge"),
    "footer hairline": await part(page, "footer.counts", "border-top-color", "edge"),
    answer: await part(page, ".cm-answer:not(.cm-answer-reason)", "color", "text"),
    "answer reason": await part(page, ".cm-answer.cm-answer-reason", "color", "text"),
    "keycap text": await part(page, ".keycap", "color", "text"),
    "keycap edge": await part(page, ".keycap", "border-top-color", "edge"),
  };
}

function parse(color: string): [number, number, number, number] {
  const parts = color.match(/[\d.]+/g)?.map(Number);
  if (!color.startsWith("rgb") || parts === undefined || parts.length < 3) throw new Error(`not an rgb color: ${color}`);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
}

const over = (color: string, under: readonly number[]): number[] => {
  const [r, g, b, a] = parse(color);
  return [r, g, b].map((channel, i) => channel * a + (under[i] ?? 0) * (1 - a));
};

function luminance(rgb: readonly number[]): number {
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function ratio(a: readonly number[], b: readonly number[]): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return Math.round((((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05)) * 100) / 100;
}

/** Each part's contrast ratio against what sits behind it: the editor's surface with every fill between it and the part laid over. */
async function ratios(page: Page, scheme: Scheme, mark: Part): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const [name, { color, behind }] of Object.entries({ "heading mark": mark, ...(await drawn(page)) })) {
    const backdrop = behind.reduce<readonly number[]>((under, fill) => over(fill, under), surfaces[scheme]);
    result[name] = ratio(over(color, backdrop), backdrop);
  }
  return result;
}

test("the contrast arithmetic gives WCAG's own figures", () => {
  expect(ratio([0, 0, 0], [255, 255, 255])).toBe(21);
  expect(ratio([118, 118, 118], [255, 255, 255])).toBe(4.54);
  expect(ratio([128, 128, 128], [255, 255, 255])).toBe(3.95);
  expect(over("rgba(0, 0, 0, 0.5)", [255, 255, 255])).toEqual([127.5, 127.5, 127.5]);
  expect(over("rgb(10, 20, 30)", [255, 255, 255])).toEqual([10, 20, 30]);
});

/**
 * The ratios the three tokens give under Increase Contrast, so a change to one of them shows here as
 * a number. An answer sits on its code block's fill, and the keycap is on the chosen row of the slash
 * menu, which is the hardest place for it.
 */
const measured: Record<Scheme, Record<string, number>> = {
  light: { "heading mark": 7.86, bullet: 7.86, "checkbox edge": 7.86, rule: 4.94, "footer hairline": 4.94, answer: 7.51, "answer reason": 5.55, "keycap text": 6.71, "keycap edge": 4.65 },
  dark: { "heading mark": 10.07, bullet: 10.07, "checkbox edge": 10.07, rule: 7.51, "footer hairline": 7.51, answer: 8.33, "answer reason": 6.11, "keycap text": 4.73, "keycap edge": 4.81 },
};

for (const scheme of ["light", "dark"] as const) {
  test(`with Increase Contrast every quiet part reaches 4.5 to 1, ${scheme}`, async ({ page }) => {
    const mark = await open(page, scheme, "more");
    const found = await ratios(page, scheme, mark);
    expect(Object.entries(found).filter(([, value]) => value < 4.5)).toEqual([]);
    expect(found).toEqual(measured[scheme]);
  });

  test(`without it the hairline stays a hairline, ${scheme}`, async ({ page }) => {
    const mark = await open(page, scheme, "no-preference");
    const found = await ratios(page, scheme, mark);
    expect(found.rule).toBeLessThan(2);
    expect(found["footer hairline"]).toBeLessThan(2);
  });
}
