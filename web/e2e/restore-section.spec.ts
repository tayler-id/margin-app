import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.26: Restore Section from Snapshot… lists the open note's snapshots, shows the chosen one's
// version of the caret's section, and Enter puts that section alone back. The page asks native
// with listSnapshots and readSnapshot, which this spec answers from snapshots it keeps.

const note = "# Plan\n\nIntro.\n\n## Light\n\nNow.\n\n## Dark\n\nNight.\n";
const day = new Date();
const at = (days: number, hour: number, minute: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() - days, hour, minute).toISOString();
const snapshots = [
  { name: "today.md", at: at(0, 9, 15), text: "# Plan\n\nIntro.\n\n## Light\n\nThen.\nAnd more.\n\n## Dark\n\nOld night.\n" },
  { name: "yesterday.md", at: at(1, 18, 3), text: "# Plan\n\nIntro.\n\n## Dark\n\nNight.\n" },
  { name: "same.md", at: at(3, 10, 0), text: "# Plan\n\n## Light\n\nNow.\n" },
  { name: "bad.md", at: at(4, 10, 0), problem: "That snapshot is not text Margin can read." },
];

async function open(page: Page, options: { text?: string; caret?: number; given?: typeof snapshots } = {}): Promise<() => Promise<string>> {
  const text = options.text ?? note;
  await openEditorPage(page);
  await page.evaluate((given) => {
    Object.assign(window, { __snapshots: given });
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; name?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "listSnapshots" && message.type !== "readSnapshot") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      const held = (window as unknown as { __snapshots: typeof given }).__snapshots;
      if (message.type === "listSnapshots") return Promise.resolve({ snapshots: held.map(({ name, at }) => ({ name, at })) });
      const found = held.find((snapshot) => snapshot.name === message.name);
      return Promise.resolve(found?.text !== undefined ? { text: found.text } : { problem: found?.problem ?? "Margin has no such snapshot of this note." });
    };
  }, options.given ?? snapshots);
  const caret = options.caret ?? text.indexOf("Now.");
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-content").focus();
  let last = text;
  return async () => {
    const flushed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (flushed) last = flushed.text;
    return last;
  };
}

async function run(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Restore Section from Snapshot");
  await page.keyboard.press("Enter");
}

const list = (page: Page) => page.getByRole("listbox", { name: "Snapshots" });
const chosenVersion = (page: Page) => list(page).locator(".snapshot-version");
const toast = (page: Page) => page.locator(".toast");

test("the list holds the note's snapshots newest first, and the chosen one shows its version of the section", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(page.getByRole("combobox", { name: "Filter snapshots" })).toBeFocused();
  const rows = list(page).getByRole("option");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("Today 09:15");
  await expect(rows.nth(1)).toContainText("Yesterday 18:03");
  await expect(rows.nth(2)).toContainText(/^[A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2} 10:00/);
  await expect(chosenVersion(page).locator(".snapshot-version-line")).toHaveText(["## Light", "", "Then.", "And more."]);
  await expect(page.locator(".cm-outline-empty")).toHaveText("Enter puts back Light only");
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "listSnapshots")).toEqual([{ type: "listSnapshots", id: "Draft.md" }]);
});

test("Enter puts back the section alone, and ⌘Z takes it back", async ({ page }) => {
  const text = await open(page);
  await run(page);
  await expect(chosenVersion(page)).toContainText("Then.");
  await page.keyboard.press("Enter");
  await expect(list(page)).toHaveCount(0);
  await expect(toast(page)).toHaveText("Restored Light from Today 09:15. ⌘Z puts it back.");
  expect(await text()).toBe("# Plan\n\nIntro.\n\n## Light\n\nThen.\nAnd more.\n\n## Dark\n\nNight.\n");
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(note);
});

test("a snapshot without the section, or with the same section, says so and changes nothing", async ({ page }) => {
  const text = await open(page);
  await run(page);
  await page.keyboard.press("ArrowDown");
  await expect(chosenVersion(page)).toHaveText("No section Light in this snapshot.");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText("The snapshot from Yesterday 18:03 has no section Light.");
  await expect(list(page)).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(chosenVersion(page)).toHaveText("Same as now.");
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText(/^Light in the snapshot from [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2} 10:00 is the same as now\.$/);
  await expect(list(page)).toHaveCount(1);
  expect(await text()).toBe(note);
});

test("a snapshot that cannot be read says why, and a long version shows 12 lines and a count of the rest", async ({ page }) => {
  const long = "# Plan\n\n## Light\n\n" + Array.from({ length: 14 }, (_, n) => `Line ${n + 1}.`).join("\n") + "\n";
  await open(page, { given: [{ name: "long.md", at: at(0, 9, 15), text: long }, ...snapshots.slice(3)] });
  await run(page);
  await expect(chosenVersion(page).locator(".snapshot-version-line")).toHaveCount(12);
  await expect(chosenVersion(page).locator(".snapshot-version-note")).toHaveText("4 more lines");
  await page.keyboard.press("ArrowDown");
  await expect(chosenVersion(page)).toHaveText("That snapshot is not text Margin can read.");
});

test("a note with no snapshots says so, and a second run shows the ones taken since", async ({ page }) => {
  await open(page, { given: [] });
  await run(page);
  await expect(list(page).getByRole("option")).toHaveCount(0);
  await expect(page.locator(".cm-outline-empty")).toHaveText("No snapshots of this note yet");
  await page.evaluate((first) => Object.assign(window, { __snapshots: [first] }), snapshots[0]);
  await run(page);
  await expect(list(page).getByRole("option")).toHaveCount(1);
  await expect(chosenVersion(page)).toContainText("Then.");
});

test("a section that left the note while the list was open is not put back", async ({ page }) => {
  await open(page);
  await run(page);
  await expect(chosenVersion(page)).toContainText("Then.");
  const outside = "# Plan\n\nIntro.\n\n## Dark\n\nNight.\n";
  await receive(page, { type: "applyExternalText", id: "Draft.md", text: outside });
  await page.getByRole("combobox", { name: "Filter snapshots" }).focus();
  await page.keyboard.press("Enter");
  await expect(toast(page)).toHaveText("Light is no longer in this note.");
  // Native wrote the outside text, so a page that changed nothing has nothing to save.
  expect(await receive(page, { type: "flush" })).toBeNull();
  await expect(page.locator(".cm-content")).not.toContainText("Now.");
});

test("with no heading above the caret it says what to do and asks native nothing", async ({ page }) => {
  await open(page, { text: "Lead words.\n\n## Light\n\nNow.\n", caret: 2 });
  await run(page);
  await expect(toast(page)).toHaveText("Put the caret in a section under a heading to restore it.");
  await expect(list(page)).toHaveCount(0);
  expect((await sent(page)).filter((m) => (m as { type: string }).type === "listSnapshots")).toEqual([]);
});
