import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive, sent } from "./editor-page";

// M24.171: a note pinned beside the draft. The page asks native for the note's text with
// peekNote, which this spec answers from a map of notes it keeps in the page.

const harbour = [
  "# Harbour",
  "",
  "The pier is $40$ metres long. See [[Gamma]].",
  "",
  "- [ ] Paint the rails",
  "",
  '![The pier](img/pier.png "From the wall")',
  "",
  "```js",
  "const posts = 40;",
  "```",
  "",
  '<span onclick="alert(1)">Clickable</span>',
  "",
  ...Array.from({ length: 40 }, (_, index) => `Line ${index + 1} of the harbour notes.\n`),
].join("\n");

const notes: Record<string, string> = {
  "Notes/Harbour.md": harbour,
  "Gamma.md": "# Gamma\n\nThird note.\n",
  "Plain.md": "---\nflavor: commonmark\n---\n# Plain\n\nCost: $5 and $x$.\n",
  "Copy.md": harbour,
};

async function open(page: Page, width = 760): Promise<void> {
  await page.setViewportSize({ width, height: 640 });
  await openEditorPage(page, { noteIds: ["Draft.md", "Notes/Harbour.md", "Gamma.md", "Plain.md", "Copy.md"] });
  await page.evaluate((given) => {
    const store = { ...given };
    // A read of a note named in __slow answers after the next one does, as a slow disk might.
    const slow: string[] = [];
    Object.assign(window, { __notes: store, __slow: slow });
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string; id?: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "peekNote") return previous(message);
      const text = store[message.id ?? ""];
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      const reply = text === undefined ? { problem: `${message.id} is no longer in the notes folder.` } : { text };
      const late = slow.indexOf(message.id ?? "");
      if (late < 0) return Promise.resolve(reply);
      slow.splice(late, 1);
      return new Promise((resolve) => setTimeout(() => resolve(reply), 400));
    };
  }, notes);
  await receive(page, { type: "openDocument", id: "Draft.md", epoch: 1, text: "# Draft\n\nWriting here.\n", profile: "all" });
  await page.locator(".cm-content").focus();
}

/** Changes a note as native would hold it, then tells the page the folder changed. */
async function change(page: Page, id: string, text: string | undefined): Promise<void> {
  await page.evaluate(([note, words]) => {
    const store = (window as unknown as { __notes: Record<string, string> }).__notes;
    if (words === null) delete store[note];
    else store[note] = words;
  }, [id, text ?? null] as const);
  await receive(page, { type: "notesChanged" });
}

async function pin(page: Page, filter: string): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Pin Reference Note");
  await page.keyboard.press("Enter");
  const picker = page.getByRole("combobox", { name: "Pin a note as reference" });
  await expect(picker).toBeFocused();
  await picker.fill(filter);
  await page.keyboard.press("Enter");
}

const pane = (page: Page) => page.getByRole("complementary", { name: /^Reference/ });

test("the list offers the folder's other notes, and the one chosen is drawn beside the draft", async ({ page }) => {
  await open(page);
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Pin Reference Note");
  await page.keyboard.press("Enter");
  // The note in the editor is not offered.
  await expect(page.getByRole("listbox", { name: "Notes" }).getByRole("option")).toHaveText(["Copy", "Gamma", "HarbourNotes", "Plain"]);
  await page.getByRole("combobox", { name: "Pin a note as reference" }).fill("harb");
  await page.keyboard.press("Enter");
  await expect(pane(page)).toHaveAccessibleName("Reference: Harbour");
  await expect(pane(page).locator(".reference-kicker")).toHaveText("Reference");
  await expect(pane(page).locator(".reference-title")).toHaveText("Harbour");
  const body = pane(page).locator(".reference-body");
  await expect(body).toBeVisible();
  await expect(body.locator("h1")).toHaveText("Harbour");
  await expect(body.locator(".math-inline .katex")).toHaveCount(1, { timeout: 5000 });
  await expect(body.locator("pre.shiki")).toHaveCount(1, { timeout: 5000 });
  // An image is read from the reference note's own folder, and its title is its caption.
  await expect(body.locator("img")).toHaveAttribute("src", "margin-file:///Notes/img/pier.png");
  await expect(body.locator("figure.image figcaption")).toHaveText("From the wall");
  // The note's HTML is sanitized as the preview's is.
  await expect(body.locator("span", { hasText: "Clickable" })).toHaveCount(1);
  expect(await body.locator("span", { hasText: "Clickable" }).getAttribute("onclick")).toBeNull();
  // The list goes, and the editor has the keys again.
  await expect(page.getByRole("listbox", { name: "Notes" })).toHaveCount(0);
  await expect(page.locator(".cm-content")).toBeFocused();
  expect(((await sent(page)) as { type: string; id?: string }[]).filter(({ type }) => type === "peekNote")).toEqual([{ type: "peekNote", id: "Notes/Harbour.md" }]);
});

test("the pane stands beside the editor when the page is wide, under it when narrow, and only in edit mode", async ({ page }) => {
  await open(page);
  await pin(page, "harb");
  await expect(pane(page)).toBeVisible();
  const beside = await page.evaluate(() => {
    const editor = document.querySelector(".cm-editor")?.getBoundingClientRect();
    const reference = document.querySelector(".reference")?.getBoundingClientRect();
    return editor && reference ? { left: reference.left >= editor.right - 1, top: Math.abs(reference.top - editor.top) < 2 } : null;
  });
  expect(beside).toEqual({ left: true, top: true });
  await receive(page, { type: "setMode", mode: "split" });
  await expect(pane(page)).toBeHidden();
  await expect(page.locator("article.preview")).toBeVisible();
  await receive(page, { type: "setMode", mode: "preview" });
  await expect(pane(page)).toBeHidden();
  await receive(page, { type: "setMode", mode: "edit" });
  await expect(pane(page)).toBeVisible();
  await page.setViewportSize({ width: 510, height: 640 });
  const under = await page.evaluate(() => {
    const editor = document.querySelector(".cm-editor")?.getBoundingClientRect();
    const reference = document.querySelector(".reference")?.getBoundingClientRect();
    return editor && reference ? reference.top >= editor.bottom - 1 : null;
  });
  expect(under).toBe(true);
});

test("a link in the pane asks native for its note, and a task box in it does not change", async ({ page }) => {
  await open(page);
  await pin(page, "harb");
  const body = pane(page).locator(".reference-body");
  await body.getByRole("link", { name: "Gamma" }).click();
  const asked = ((await sent(page)) as { type: string }[]).filter(({ type }) => type === "openWikiLink");
  expect(asked).toEqual([{ type: "openWikiLink", target: "Gamma", create: true }]);
  // The note is read-only here, so its task box is drawn disabled.
  const box = body.locator("input[type=checkbox]");
  await expect(box).toBeDisabled();
  await expect(box).not.toBeChecked();
});

test("a note in another flavor is drawn in its own", async ({ page }) => {
  await open(page);
  await pin(page, "plain");
  const body = pane(page).locator(".reference-body");
  await expect(body.locator("h1")).toHaveText("Plain");
  // CommonMark has no math, so the dollars stay as written.
  await expect(body.locator("p")).toHaveText("Cost: $5 and $x$.");
  await expect(body.locator(".katex")).toHaveCount(0);
});

test("the pane is read again when the folder changes, and keeps its scroll", async ({ page }) => {
  await open(page);
  await pin(page, "harb");
  const body = pane(page).locator(".reference-body");
  await expect(body.locator("h1")).toHaveText("Harbour");
  await body.evaluate((node) => {
    node.scrollTop = 300;
  });
  // A change elsewhere leaves the drawing alone, node for node.
  await body.locator("h1").evaluate((heading) => Object.assign(window, { __heading: heading }));
  await change(page, "Gamma.md", "# Gamma\n\nChanged.\n");
  await expect(body.locator("h1")).toHaveText("Harbour");
  expect(await page.evaluate(() => (window as unknown as { __heading: Element }).__heading.isConnected)).toBe(true);
  await change(page, "Notes/Harbour.md", harbour.replace("Line 1 of", "Line one of"));
  await expect(body.locator("p", { hasText: "Line one of the harbour notes." })).toHaveCount(1);
  expect(await body.evaluate((node) => node.scrollTop)).toBe(300);
  // Another note pinned starts at its top, even one with the same text as the one it replaces.
  await change(page, "Copy.md", harbour.replace("Line 1 of", "Line one of"));
  await pin(page, "copy");
  await expect(pane(page).locator(".reference-title")).toHaveText("Copy");
  await expect(body.locator("h1")).toHaveText("Harbour");
  expect(await body.evaluate((node) => node.scrollTop)).toBe(0);
});

test("a read that answers late does not draw over a newer one", async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as unknown as { __slow: string[] }).__slow.push("Notes/Harbour.md"));
  await pin(page, "harb");
  await change(page, "Notes/Harbour.md", "# Newer\n");
  const body = pane(page).locator(".reference-body");
  await expect(body.locator("h1")).toHaveText("Newer");
  await page.waitForTimeout(600);
  await expect(body.locator("h1")).toHaveText("Newer");
});

test("a renamed note stays pinned under its new title, and a gone note says so", async ({ page }) => {
  await open(page);
  await pin(page, "harb");
  await change(page, "Notes/Port.md", harbour.replace("# Harbour", "# Port"));
  // Another note's rename leaves the pinned one as it is.
  await receive(page, { type: "noteMoved", from: "Gamma.md", to: "G2.md" });
  await expect(pane(page)).toHaveAccessibleName("Reference: Harbour");
  await receive(page, { type: "noteMoved", from: "Notes/Harbour.md", to: "Notes/Port.md" });
  await expect(pane(page).locator(".reference-title")).toHaveText("Port");
  await change(page, "Notes/Harbour.md", undefined);
  await expect(pane(page).locator(".reference-body h1")).toHaveText("Port");
  await change(page, "Notes/Port.md", undefined);
  await expect(pane(page).locator(".reference-body")).toHaveText("Notes/Port.md is no longer in the notes folder.");
});

test("Unpin closes the pane, from its button and from the palette", async ({ page }) => {
  await open(page);
  await pin(page, "harb");
  await expect(pane(page).getByRole("button", { name: "Unpin" })).toBeVisible();
  await pane(page).getByRole("button", { name: "Unpin" }).click();
  await expect(page.getByRole("complementary")).toHaveCount(0);
  await expect(page.locator(".cm-content")).toBeFocused();
  await pin(page, "gam");
  await expect(pane(page)).toHaveAccessibleName("Reference: Gamma");
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Unpin Reference Note");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("complementary")).toHaveCount(0);
});

test("the pane's head is a kicker and a title over one neutral hairline, with no accent", async ({ page }) => {
  await open(page);
  await pin(page, "harb");
  await expect(pane(page)).toBeVisible();
  const look = await pane(page).evaluate((aside) => {
    const token = (name: string) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${name})`;
      aside.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const part = (selector: string) => {
      const node = aside.querySelector(selector);
      if (!node) throw new Error(`no ${selector}`);
      return getComputedStyle(node);
    };
    const button = part(".reference-unpin");
    return {
      kicker: [part(".reference-kicker").textTransform, part(".reference-kicker").color],
      title: part(".reference-title").color,
      edge: `${getComputedStyle(aside).borderLeftWidth} ${getComputedStyle(aside).borderLeftStyle} ${getComputedStyle(aside).borderLeftColor}`,
      button: `${button.borderTopStyle} ${button.outlineStyle} ${button.color}`,
      label: token("--label"),
      secondary: token("--secondary-label"),
      hairline: token("--hairline"),
    };
  });
  expect(look.kicker).toEqual(["uppercase", look.secondary]);
  expect(look.title).toBe(look.label);
  expect(look.edge).toBe(`1px solid ${look.hairline}`);
  expect(look.button).toBe(`none none ${look.secondary}`);
  // The button the keyboard reaches shows it by the label color and an underline, with no ring.
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ArrowRight");
  const focused = await pane(page).getByRole("button", { name: "Unpin" }).evaluate((button) => {
    button.focus();
    const style = getComputedStyle(button);
    return { ring: style.outlineStyle, line: style.textDecorationLine, color: style.color };
  });
  expect(focused).toEqual({ ring: "none", line: "underline", color: look.label });
});
