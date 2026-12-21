import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.4: switching between the editor, the preview and both keeps the caret, the selection, the
// folds, and the place in the note.

const section = (name: string, from: number): string => `# ${name}\n\n` + Array.from({ length: 40 }, (_, at) => `Paragraph ${from + at}.\n`).join("\n") + "\n";
const note = section("One", 1) + section("Two", 41) + section("Three", 81);
type Mode = "edit" | "split" | "preview";

async function open(page: Page, extra: Record<string, unknown> = {}): Promise<() => Promise<string>> {
  await page.setViewportSize({ width: 900, height: 600 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Plan.md", epoch: 1, text: note, profile: "all", ...extra });
  await page.locator(".cm-line").first().waitFor();
  let last = note;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

async function mode(page: Page, to: Mode): Promise<void> {
  await receive(page, { type: "setMode", mode: to });
  // The page lays the new pane out and puts it in its place in the frames after.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.waitForTimeout(150);
}

/** The number of the first paragraph whose top is inside the pane, in the editor or in the preview. */
function top(page: Page, pane: "editor" | "preview"): Promise<number> {
  return page.evaluate((which) => {
    const scroller = document.querySelector(which === "editor" ? ".cm-scroller" : "article.preview");
    if (!scroller) throw new Error(`no ${which}`);
    const edge = scroller.getBoundingClientRect().top;
    for (const line of scroller.querySelectorAll(which === "editor" ? ".cm-line" : "p")) {
      const found = /Paragraph (\d+)\./.exec(line.textContent ?? "");
      if (found && line.getBoundingClientRect().top >= edge - 1) return Number(found[1]);
    }
    throw new Error(`no paragraph in view in the ${which}`);
  }, pane);
}

/** Scrolls a pane so the paragraph of this number is at its top. */
async function scrollTo(page: Page, pane: "editor" | "preview", paragraph: number): Promise<void> {
  await page.evaluate(
    ([which, number]) => {
      const scroller = document.querySelector(which === "editor" ? ".cm-scroller" : "article.preview");
      if (!scroller) throw new Error(`no ${which}`);
      const line = [...scroller.querySelectorAll(which === "editor" ? ".cm-line" : "p")].find((one) => one.textContent === `Paragraph ${number}.`);
      if (!line) throw new Error(`no paragraph ${number} drawn in the ${which}`);
      scroller.scrollTop += line.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    },
    [pane, paragraph] as const,
  );
  await page.waitForTimeout(150);
}

/** The editor draws only the lines near its window, so it goes down the note a few paragraphs at a time. */
async function down(page: Page, paragraph: number): Promise<void> {
  for (let step = 6; step < paragraph; step += 6) await scrollTo(page, "editor", step);
  await scrollTo(page, "editor", paragraph);
}

test("the caret and a selection are where they were after a trip through the preview and split", async ({ page }) => {
  const at = note.indexOf("Paragraph 5.") + 4;
  const text = await open(page, { selection: { anchor: at, head: at } });
  // The editor has the keys when the trip starts, and nothing gives them back by hand after it.
  await page.locator(".cm-content").focus();
  for (const next of ["preview", "split", "edit"] as const) await mode(page, next);
  await page.keyboard.type("X");
  expect(await text()).toContain("ParaXgraph 5.");

  const from = note.indexOf("Paragraph 7.");
  const range = await open(page, { selection: { anchor: from, head: from + "Paragraph 7".length } });
  await page.locator(".cm-content").focus();
  for (const next of ["split", "preview", "edit"] as const) await mode(page, next);
  await page.keyboard.type("Y");
  expect(await range()).toContain("Paragraph 6.\n\nY.\n\nParagraph 8.");

  // An editor that did not have the keys is not handed them by the trip.
  const idle = await open(page);
  for (const next of ["preview", "edit"] as const) await mode(page, next);
  await page.keyboard.type("Z");
  expect(await idle()).toBe(note);
});

test("a folded section is still folded after the preview and after split", async ({ page }) => {
  await open(page, { selection: { anchor: note.indexOf("# Two") + 3, head: note.indexOf("# Two") + 3 } });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "runCommand", name: "editor.foldSection" });
  await expect(page.locator(".cm-foldPlaceholder")).toHaveCount(1);
  for (const next of ["preview", "split", "edit"] as const) await mode(page, next);
  await expect(page.locator(".cm-foldPlaceholder")).toHaveCount(1);
  await expect(page.locator(".cm-line", { hasText: "Paragraph 45." })).toHaveCount(0);
});

test("the editor is where it was after the preview and back", async ({ page }) => {
  await open(page);
  await down(page, 70);
  expect(await top(page, "editor")).toBe(70);
  await mode(page, "preview");
  await mode(page, "edit");
  expect(Math.abs((await top(page, "editor")) - 70)).toBeLessThanOrEqual(1);
});

test("the preview opens at the place the editor was at, and the editor at the place the preview was at", async ({ page }) => {
  await open(page);
  await down(page, 70);
  await mode(page, "preview");
  expect(Math.abs((await top(page, "preview")) - 70)).toBeLessThanOrEqual(1);
  await scrollTo(page, "preview", 30);
  await mode(page, "edit");
  expect(Math.abs((await top(page, "editor")) - 30)).toBeLessThanOrEqual(1);
});

test("from the preview alone to both, the editor comes to where the preview was and the two stand together", async ({ page }) => {
  await open(page);
  await mode(page, "preview");
  await scrollTo(page, "preview", 90);
  await mode(page, "split");
  expect(Math.abs((await top(page, "preview")) - 90)).toBeLessThanOrEqual(1);
  expect(Math.abs((await top(page, "editor")) - 90)).toBeLessThanOrEqual(1);
});
