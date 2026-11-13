import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.12: an image's alt text and caption are edited in a sheet, and the caption, which is the
// image's Markdown title, is drawn under the image in the preview.

const source = 'Before\n\n![A dot](img/a.png "The dot")\n\nAfter\n';

async function open(page: Page, text: string, caret: number): Promise<() => Promise<string | null>> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Pictures.md", epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-line").first().waitFor();
  await page.locator(".cm-content").focus();
  return async () => ((await receive(page, { type: "flush" })) as { text: string } | null)?.text ?? null;
}

async function runCommand(page: Page): Promise<void> {
  await receive(page, { type: "showPalette" });
  await page.getByRole("combobox", { name: "Command" }).fill("Alt text and caption");
  await page.keyboard.press("Enter");
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Alt text and caption" });
const alt = (page: Page) => sheet(page).getByLabel("Alt text");
const caption = (page: Page) => sheet(page).getByLabel("Caption");

test("from the palette a sheet opens with the image's alt text and caption, and the alt text has the keys", async ({ page }) => {
  await open(page, source, source.indexOf("dot"));
  await runCommand(page);
  await expect(sheet(page)).toBeVisible();
  await expect(alt(page)).toHaveValue("A dot");
  await expect(caption(page)).toHaveValue("The dot");
  await expect(alt(page)).toBeFocused();
  await expect(sheet(page).getByRole("button")).toHaveText(["Cancel", "Save"]);
  await expect(sheet(page)).toHaveAttribute("aria-modal", "true");
  await expect(sheet(page).getByRole("heading")).toHaveText("Alt text and caption");
  await expect(sheet(page).locator(".image-text-row")).toHaveText(["Alt textWhat the image shows, for a reader who cannot see it.", "CaptionDrawn under the image."]);
  const look = await sheet(page).evaluate((form) => {
    const token = (name: string, property: "color" | "backgroundColor" = "color") => {
      const probe = document.createElement("span");
      probe.style[property] = `var(${name})`;
      form.append(probe);
      const value = getComputedStyle(probe)[property];
      probe.remove();
      return value;
    };
    const kicker = form.querySelector(".image-text-label");
    const hint = form.querySelector(".image-text-hint");
    const [first, second] = form.querySelectorAll("input");
    if (!kicker || !hint || !first || !second) throw new Error("the sheet lacks a part");
    const field = getComputedStyle(first);
    return {
      kicker: getComputedStyle(kicker).textTransform,
      hint: [getComputedStyle(hint).color, token("--tertiary-label")],
      border: [`${field.borderTopWidth} ${field.borderTopStyle} ${field.borderTopColor}`, `1px solid ${token("--hairline")}`],
      ring: field.outlineStyle,
      focused: [field.backgroundColor, token("--field-focus", "backgroundColor")],
      resting: [getComputedStyle(second).backgroundColor, token("--field-surface", "backgroundColor")],
    };
  });
  // Each field has one neutral hairline and no ring, and the one with the keys shows it by its surface.
  expect(look.kicker).toBe("uppercase");
  expect(look.ring).toBe("none");
  expect(look.hint[0]).toBe(look.hint[1]);
  expect(look.border[0]).toBe(look.border[1]);
  expect(look.focused[0]).toBe(look.focused[1]);
  expect(look.resting[0]).toBe(look.resting[1]);
  expect(look.focused[0]).not.toBe(look.resting[0]);
  // The alt text is selected, so typing replaces it.
  await page.keyboard.type("New");
  await expect(alt(page)).toHaveValue("New");
});

test("Save is its own undo step, apart from typing done just before it and just after it", async ({ page }) => {
  // CodeMirror joins changes that touch and come within half a second, so the clock stands still here.
  await page.clock.setFixedTime(new Date(2026, 10, 13, 9, 0));
  const text = await open(page, source, source.indexOf("dot"));
  await page.keyboard.type("x");
  await runCommand(page);
  await expect(alt(page)).toHaveValue("A xdot");
  await alt(page).fill("A new dot");
  await alt(page).press("Enter");
  await expect(sheet(page)).toHaveCount(0);
  await page.keyboard.type("y");
  const typed = await text();
  expect(typed?.replace("y", "")).toBe('Before\n\n![A new dot](img/a.png "The dot")\n\nAfter\n');
  expect(typed).toContain("y");
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe('Before\n\n![A new dot](img/a.png "The dot")\n\nAfter\n');
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe('Before\n\n![A xdot](img/a.png "The dot")\n\nAfter\n');
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(source);
});

test("Save writes both as one step that undo takes back, and the note has the keys again", async ({ page }) => {
  const text = await open(page, source, source.indexOf("dot"));
  await runCommand(page);
  await alt(page).fill("A [new] dot");
  await caption(page).fill('Said "hi"');
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await text()).toBe('Before\n\n![A \\[new\\] dot](img/a.png "Said \\"hi\\"")\n\nAfter\n');
  await page.keyboard.press("Meta+z");
  expect(await text()).toBe(source);
  await page.keyboard.type("!");
  expect(await text()).toContain("!");
});

test("Return saves from either field, and an empty caption takes the title away", async ({ page }) => {
  const text = await open(page, source, source.indexOf("dot"));
  await runCommand(page);
  await caption(page).fill("");
  await caption(page).press("Enter");
  await expect(sheet(page)).toHaveCount(0);
  expect(await text()).toBe("Before\n\n![A dot](img/a.png)\n\nAfter\n");
  await runCommand(page);
  await alt(page).fill("Just a dot");
  await alt(page).press("Enter");
  expect(await text()).toBe("Before\n\n![Just a dot](img/a.png)\n\nAfter\n");
});

test("Esc and Cancel change nothing, and neither does Save with nothing changed", async ({ page }) => {
  const text = await open(page, source, source.indexOf("dot"));
  await runCommand(page);
  await alt(page).fill("Something else");
  // Esc that the page does not take goes on to native, which closes the panel.
  await page.evaluate(() =>
    window.addEventListener("keydown", (event) => {
      if (event.key === "Escape") Object.assign(window, { __escTaken: event.defaultPrevented });
    }),
  );
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __escTaken?: boolean }).__escTaken)).toBe(true);
  await runCommand(page);
  await expect(alt(page)).toHaveValue("A dot");
  await caption(page).fill("Another");
  await sheet(page).getByRole("button", { name: "Cancel" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await runCommand(page);
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  // Nothing was written, so the note has nothing to save.
  expect(await text()).toBeNull();
});

test("a note loaded under the open sheet is not written to", async ({ page }) => {
  const text = await open(page, source, source.indexOf("dot"));
  await runCommand(page);
  await alt(page).fill("Changed");
  await receive(page, { type: "openDocument", id: "Other.md", epoch: 2, text: "Another note with no image.\n", profile: "all" });
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await text()).toBeNull();
  await expect(page.locator(".cm-line").first()).toHaveText("Another note with no image.");
});

test("exported HTML has the figure and its caption too", async ({ page }) => {
  await open(page, source, 0);
  const rendered = (await receive(page, { type: "renderHTML" })) as { html: string };
  expect(rendered.html).toContain('<figure class="image"><img src="margin-file:///img/a.png" alt="A dot"><figcaption>The dot</figcaption></figure>');
});

test("with the caret on no image, a notice says where to put it", async ({ page }) => {
  await open(page, "Plain words\n\n![a][ref]\n\n[ref]: x.png\n", 2);
  await runCommand(page);
  await expect(page.locator(".toast")).toHaveText("Put the caret on an image that has a path.");
  await expect(sheet(page)).toHaveCount(0);
});

test("an image named by a reference gets the notice and no sheet", async ({ page }) => {
  const text = "Plain words\n\n![a][ref]\n\n[ref]: x.png\n";
  await open(page, text, text.indexOf("![a]") + 3);
  await runCommand(page);
  await expect(page.locator(".toast")).toHaveText("Put the caret on an image that has a path.");
  await expect(sheet(page)).toHaveCount(0);
});

test("a read-only note has no such sheet", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id: "Locked.md", epoch: 1, text: source, profile: "all", selection: { anchor: 12, head: 12 }, readOnly: "This file is locked." });
  await page.locator(".cm-content").focus();
  await runCommand(page);
  await page.waitForTimeout(300);
  await expect(sheet(page)).toHaveCount(0);
});

test("the preview draws an image that stands alone with a title as a figure with its caption", async ({ page }) => {
  const text = 'One\n\n![A dot](img/a.png "The <dot> & co")\n\nIn a line ![small](img/b.png "not a caption") of words.\n\n![No title](img/c.png)\n';
  await open(page, text, 0);
  await receive(page, { type: "setMode", mode: "preview" });
  const preview = page.locator("article.preview");
  await expect(preview.locator("figure.image")).toHaveCount(1);
  await expect(preview.locator("figure.image figcaption")).toHaveText("The <dot> & co");
  await expect(preview.locator("figure.image img")).toHaveAttribute("alt", "A dot");
  // The caption is drawn once, and not again as the image's tooltip.
  expect(await preview.locator("figure.image img").getAttribute("title")).toBeNull();
  // An image inside a line of words, and one with no title, stay as they are.
  await expect(preview.locator("p img")).toHaveCount(2);
  await expect(preview.locator('p img[alt="small"]')).toHaveAttribute("title", "not a caption");
  const shapes = await preview.locator("figure.image").evaluate((figure) => ({ line: figure.getAttribute("data-source-line"), children: [...figure.children].map((child) => child.tagName) }));
  // The figure keeps the paragraph's mark of its line, which counts from its block's start.
  expect(shapes).toEqual({ line: "0", children: ["IMG", "FIGCAPTION"] });
  const look = await preview.locator("figure.image figcaption").evaluate((caption) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--secondary-label)";
    caption.append(probe);
    const secondary = getComputedStyle(probe).color;
    probe.remove();
    const figure = caption.parentElement;
    const words = document.querySelector("article.preview p");
    if (!figure || !words) throw new Error("no figure or no paragraph");
    const size = parseFloat(getComputedStyle(caption).fontSize) / parseFloat(getComputedStyle(words).fontSize);
    const image = figure.querySelector("img");
    if (!image) throw new Error("no image");
    const gap = Math.round(caption.getBoundingClientRect().top - image.getBoundingClientRect().bottom);
    return { color: getComputedStyle(caption).color, secondary, size: size.toFixed(3), left: getComputedStyle(figure).marginLeft, gap };
  });
  // The caption is smaller and in the secondary color, and the figure starts where the words do.
  expect(look.color).toBe(look.secondary);
  // The caption sits 6 px under the image, with no line's worth of space between them.
  expect({ size: look.size, left: look.left, gap: look.gap }).toEqual({ size: "0.857", left: "0px", gap: 6 });
});

test("an image written as HTML with an empty title gets no figure", async ({ page }) => {
  // A tag alone on its line is an HTML block. The empty span after it makes the line a paragraph.
  await open(page, 'One\n\n<img src="img/a.png" alt="A dot" title=""><span></span>\n\nTwo\n', 0);
  await receive(page, { type: "setMode", mode: "preview" });
  const preview = page.locator("article.preview");
  await expect(preview.locator("img")).toHaveCount(1);
  expect(await preview.locator("img").evaluate((image) => ({ parent: image.parentElement?.tagName, title: image.getAttribute("title") }))).toEqual({ parent: "P", title: "" });
  await expect(preview.locator("figure")).toHaveCount(0);
});
