import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, origin, receive, sent } from "./editor-page";

// SPEC "Editor typography", images (U16). WebKit here has no margin-file handler, so the page's
// margin-file URLs are pointed at a route the test answers.

function crc(bytes: Buffer): number {
  let value = -1;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
  }
  return (value ^ -1) >>> 0;
}

function chunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name), data]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(crc(body));
  return Buffer.concat([size, body, check]);
}

/** A grey PNG of `width` by `height`. */
function png(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(width, 128)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const settings = (extra: object = {}) => ({ profile: "all", fontFamily: "system", fontSize: 15, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: false, ...extra });

async function open(page: Page, text: string, options: { id?: string; settings?: object; width?: number; caret?: number } = {}): Promise<string[]> {
  const asked: string[] = [];
  await page.setViewportSize({ width: options.width ?? 640, height: 900 });
  await page.addInitScript(() => {
    Object.assign(window, { __tried: [] });
    const property = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (!property?.set || !property.get) throw new Error("no src property");
    const { get, set } = property;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      get() {
        return get.call(this);
      },
      set(value: string) {
        this.dataset.asked = value;
        (window as unknown as { __tried: string[] }).__tried.push(value);
        set.call(this, value.replace("margin-file:///", `${location.origin}/__files/`));
      },
    });
  });
  await openEditorPage(page);
  await page.route(`${origin}/__files/**`, async (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.replace("/__files/", ""));
    asked.push(name);
    if (name.includes("missing")) return route.fulfill({ status: 404 });
    return route.fulfill({ status: 200, contentType: "image/png", body: png(800, 600) });
  });
  await page.route("https://example.com/**", async (route) => {
    asked.push(route.request().url());
    await route.fulfill({ status: 200, contentType: "image/png", body: png(40, 30) });
  });
  await receive(page, { type: "setSettings", settings: settings(options.settings) });
  const selection = options.caret === undefined ? {} : { selection: { anchor: options.caret, head: options.caret } };
  await receive(page, { type: "openDocument", id: options.id ?? "Note.md", epoch: 1, text, profile: "all", ...selection });
  await page.locator(".cm-line").first().waitFor();
  return asked;
}

const picture = (page: Page) => page.locator(".cm-image img");
const missing = (page: Page) => page.locator(".cm-image-missing");

/** Every URL the page set on an image, before any route or normalizing can hide it. */
const tried = (page: Page) => page.evaluate(() => (window as unknown as { __tried: string[] }).__tried);

const loaded = (page: Page) =>
  expect
    .poll(() => picture(page).first().evaluate((node) => (node as HTMLImageElement).naturalWidth), { timeout: 3000 })
    .toBeGreaterThan(0);

test("an image's title is drawn under it as its caption, and an image with none has no caption", async ({ page }) => {
  await open(page, 'Before\n\n![a photo](attachments/a.png "By the \\"old\\" harbour")\n\n![another](attachments/b.png)\n\nAfter');
  await loaded(page);
  await expect(page.locator(".cm-image")).toHaveCount(2);
  await expect(page.locator(".cm-image-caption")).toHaveText(['By the "old" harbour']);
  // The caption is under its image and inside the same holder.
  const order = await page.locator(".cm-image").first().evaluate((holder) => [...holder.children].map((child) => child.className || child.tagName));
  expect(order).toEqual(["IMG", "cm-image-caption"]);
  const colors = await page.locator(".cm-image-caption").evaluate((node) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--secondary-label)";
    node.parentElement?.append(probe);
    const secondary = getComputedStyle(probe).color;
    probe.remove();
    return { caption: getComputedStyle(node).color, secondary, size: getComputedStyle(node).fontSize };
  });
  expect(colors.caption).toBe(colors.secondary);
  expect(colors.size).toBe("12px");
});

test("a caption that changes is drawn again under the same image", async ({ page }) => {
  const text = 'Before\n\n![a photo](attachments/a.png "First")\n\nAfter';
  await open(page, text);
  await loaded(page);
  await expect(page.locator(".cm-image-caption")).toHaveText(["First"]);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 2, text: text.replace("First", "Second").replace("a photo", "a new photo"), profile: "all" });
  await expect(page.locator(".cm-image-caption")).toHaveText(["Second"]);
  await expect(page.locator(".cm-image img")).toHaveAttribute("alt", "a new photo");
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 3, text: text.replace(' "First"', ""), profile: "all" });
  await expect(page.locator(".cm-image")).toHaveCount(1);
  await expect(page.locator(".cm-image-caption")).toHaveCount(0);
});

test("an image that will not load says so and shows no caption", async ({ page }) => {
  await open(page, '![a](missing/a.png "Its caption")\n\n![b](attachments/b.png "Seen")');
  await loaded(page);
  await expect(missing(page)).toHaveText("Image not found missing/a.png");
  await expect(page.locator(".cm-image-caption")).toHaveText(["Seen"]);
});

test("typing in an image's title or its alt text draws the caption and the alt text again", async ({ page }) => {
  const text = 'Before\n\n![a photo](attachments/a.png "First")\n\nAfter';
  await open(page, text, { caret: text.indexOf('")') });
  await loaded(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.type("!");
  await expect(page.locator(".cm-line").nth(2)).toContainText('"First!"');
  await expect(page.locator(".cm-image-caption")).toHaveText(["First!"]);
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 2, text, profile: "all", selection: { anchor: 10, head: 10 } });
  await loaded(page);
  await page.locator(".cm-content").focus();
  await page.keyboard.type("X");
  await expect(page.locator(".cm-line").nth(2)).toContainText("![Xa photo]");
  await expect(page.locator(".cm-image img")).toHaveAttribute("alt", "Xa photo");
  await expect(page.locator(".cm-image-caption")).toHaveText(["First"]);
});

test("a relative image loads through margin-file, under its line", async ({ page }) => {
  const asked = await open(page, "Before\n\n![a photo](attachments/a.png)\n\nAfter");
  await loaded(page);
  expect([...new Set(asked)]).toEqual(["attachments/a.png"]);
  expect(await picture(page).getAttribute("data-asked")).toBe("margin-file:///attachments/a.png");
  expect(await picture(page).getAttribute("alt")).toBe("a photo");
  expect(await picture(page).evaluate((node) => (node as HTMLImageElement).loading)).toBe("lazy");
  const place = await picture(page).evaluate((node) => {
    const line = node.closest(".cm-line");
    if (!line) throw new Error("no line");
    const text = document.createRange();
    const first = line.firstChild;
    if (!first) throw new Error("no text");
    text.selectNodeContents(first);
    return { textBottom: text.getBoundingClientRect().bottom, imageTop: node.getBoundingClientRect().top };
  });
  expect(place.imageTop).toBeGreaterThanOrEqual(place.textBottom);
});

test("a note in a folder reaches an image by its relative path", async ({ page }) => {
  const asked = await open(page, "![a](../attachments/a.png)", { id: "Journal/Note.md" });
  await loaded(page);
  expect([...new Set(asked)]).toEqual(["attachments/a.png"]);
});

test("a wikilink embed loads from the notes folder", async ({ page }) => {
  const asked = await open(page, "![[Photos/a.png]]", { id: "Journal/Note.md" });
  await loaded(page);
  expect([...new Set(asked)]).toEqual(["Photos/a.png"]);
});

test("an 800 by 600 image is held to 320 px tall and the column's width, contained, with a 6 px radius", async ({ page }) => {
  await open(page, "![a](a.png)");
  await loaded(page);
  const read = await picture(page).evaluate((node) => {
    const line = node.closest(".cm-line");
    if (!line) throw new Error("no line");
    const style = getComputedStyle(node);
    const box = node.getBoundingClientRect();
    return { height: box.height, ratio: box.width / box.height, room: line.getBoundingClientRect().width - box.width, fit: style.objectFit, radius: style.borderTopLeftRadius };
  });
  expect(read.height).toBeLessThanOrEqual(320);
  expect(read.ratio).toBeCloseTo(800 / 600, 2);
  expect(read.room).toBeGreaterThanOrEqual(0);
  expect(read.fit).toBe("contain");
  expect(read.radius).toBe("6px");
});

test("an image wider than a narrow column shrinks to the column and keeps its shape", async ({ page }) => {
  await open(page, "![a](a.png)", { width: 300 });
  await loaded(page);
  const read = await picture(page).evaluate((node) => {
    const scroller = document.querySelector(".cm-scroller");
    if (!scroller) throw new Error("no scroller");
    const box = node.getBoundingClientRect();
    return { spill: box.right - scroller.getBoundingClientRect().right, ratio: box.width / box.height };
  });
  expect(read.spill).toBeLessThanOrEqual(0);
  expect(read.ratio).toBeCloseTo(800 / 600, 2);
});

test("a remote image draws nothing and asks nothing with the setting off, and its source stays in view", async ({ page }) => {
  await open(page, "![remote](https://example.com/a.png)\n\nLast", { settings: { hideSyntax: true } });
  await page.locator(".cm-content").focus();
  await page.keyboard.press("Meta+ArrowDown");
  await expect(page.locator(".cm-line").last()).toHaveText("Last");
  expect(await picture(page).count()).toBe(0);
  expect(await tried(page)).toEqual([]);
  expect(await page.locator(".cm-line").first().textContent()).toBe("![remote](https://example.com/a.png)");
});

test("a remote image loads with the setting on", async ({ page }) => {
  const asked = await open(page, "![remote](https://example.com/a.png)", { settings: { remoteImages: true } });
  await loaded(page);
  expect([...new Set(asked)]).toEqual(["https://example.com/a.png"]);
});

test("a file that will not load says Image not found and its path, small and secondary", async ({ page }) => {
  await open(page, "![a](missing/a.png)");
  await expect(missing(page)).toHaveText("Image not found missing/a.png");
  expect(await picture(page).count()).toBe(0);
  const read = await missing(page).evaluate((node) => ({ size: getComputedStyle(node).fontSize, color: getComputedStyle(node).color }));
  const secondary = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--secondary-label)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(read).toEqual({ size: "12px", color: secondary });
});

test("reopening a note tries an image that failed before", async ({ page }) => {
  await open(page, "![a](missing-for-now.png)");
  await expect(missing(page)).toHaveText("Image not found missing-for-now.png");
  await page.route(`${origin}/__files/missing-for-now.png`, (route) => route.fulfill({ status: 200, contentType: "image/png", body: png(40, 30) }));
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 2, text: "![a](missing-for-now.png)", profile: "all" });
  await loaded(page);
  expect(await missing(page).count()).toBe(0);
});

for (const [name, text] of [
  ["a relative path", "![a](../../secrets.png)"],
  ["an embed", "![[../../secrets.png]]"],
  ["an absolute path", "![a](/etc/secrets.png)"],
] as const) {
  test(`${name} above the notes folder asks for nothing and says Image not found`, async ({ page }) => {
    await open(page, text);
    await expect(missing(page)).toContainText("Image not found");
    expect(await tried(page)).toEqual([]);
    expect(await picture(page).count()).toBe(0);
  });
}

test("with hidden syntax on, an image stands alone away from the caret and its source shows on the caret's line", async ({ page }) => {
  await open(page, "Top\n\n![a photo](a.png)\n\nEnd", { settings: { hideSyntax: true } });
  await loaded(page);
  const line = page.locator(".cm-line", { has: page.locator(".cm-image") });
  expect(await line.textContent()).toBe("");
  await page.locator(".cm-content").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  expect(await line.textContent()).toBe("![a photo](a.png)");
  expect(await picture(page).count()).toBe(1);
});

test("a remote image's source hides too, once the setting lets it load", async ({ page }) => {
  await open(page, "Top\n\n![remote](https://example.com/a.png)", { settings: { hideSyntax: true, remoteImages: true } });
  await loaded(page);
  expect(await page.locator(".cm-line", { has: page.locator(".cm-image") }).textContent()).toBe("");
});

test("text below an image stays clickable once the image has loaded", async ({ page }) => {
  await open(page, "![a](a.png)\n\nAfter the image");
  await loaded(page);
  const point = await page.evaluate(() => {
    const line = [...document.querySelectorAll(".cm-line")].find((node) => node.textContent === "After the image");
    const text = line?.firstChild;
    if (!text) throw new Error("no line");
    const range = document.createRange();
    range.setStart(text, 6);
    range.setEnd(text, 7);
    const { left, top, height } = range.getBoundingClientRect();
    return { x: left + 1, y: top + height / 2 };
  });
  await page.mouse.click(point.x, point.y);
  await page.keyboard.type("Z");
  expect(await page.locator(".cm-line").nth(2).textContent()).toBe("After Zthe image");
});

test("the image shows with hidden syntax off too", async ({ page }) => {
  await open(page, "Top\n\n![a](a.png)");
  await loaded(page);
  expect(await page.locator(".cm-line").nth(2).textContent()).toBe("![a](a.png)");
});

test("an image in a list stays under its item", async ({ page }) => {
  await open(page, "- ![a](a.png)");
  await loaded(page);
  expect(await page.locator(".cm-list-text .cm-image, .cm-list-line .cm-image").count()).toBe(1);
});

test("an image saves nothing and keeps the note's text", async ({ page }) => {
  await open(page, "![a](a.png)");
  await loaded(page);
  expect(await receive(page, { type: "flush" })).toBeNull();
  expect((await sent(page)).filter((message) => (message as { type: string }).type === "save")).toEqual([]);
});
