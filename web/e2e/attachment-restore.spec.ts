import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, origin, receive, sent } from "./editor-page";

// M24.51: Note Health offers Restore on a missing file that a backup holds, asks native for it,
// drops each row for that file, and loads the picture again. WebKit here has no margin-file
// handler, so the page's margin-file URLs are pointed at a route the test answers.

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

function png(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(width, 128)])));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const id = "Trip/Pier.md";
const text = ["# Pier", "![pier](../attachments/pier.png) ![map](../attachments/never.png)", "", "Again ![again](../attachments/pier.png)"].join("\n");
const day = new Date();
const backup = { name: "2026-11-14 10.30.00", at: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 10, 30).toISOString(), path: "attachments/pier.png" };
const issues = [
  { kind: "missingFile", line: 1, target: "../attachments/pier.png", backup },
  { kind: "missingFile", line: 1, target: "../attachments/never.png" },
  { kind: "missingFile", line: 3, target: "../attachments/pier.png", backup },
];

/** Opens the note with pier.png missing until `state.back` is set, and native answering a restore with `reply`. */
async function open(page: Page, reply: { said: string; failed: boolean }, state: { back: boolean }): Promise<void> {
  await page.addInitScript(() => {
    const property = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (!property?.set || !property.get) throw new Error("no src property");
    const { get, set } = property;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      get() {
        return get.call(this);
      },
      set(value: string) {
        set.call(this, value.replace("margin-file:///", `${location.origin}/__files/`));
      },
    });
  });
  await openEditorPage(page);
  await page.route(`${origin}/__files/**`, async (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname.replace("/__files/", ""));
    if (name === "attachments/pier.png" && state.back) return route.fulfill({ status: 200, contentType: "image/png", body: png(80, 60) });
    return route.fulfill({ status: 404 });
  });
  await page.evaluate((answer) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const previous = margin.postMessage;
    margin.postMessage = (message) => {
      if (message.type !== "restoreFromBackup") return previous(message);
      (window as unknown as { __sent: unknown[] }).__sent.push(message);
      return Promise.resolve(answer);
    };
  }, reply);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all" });
  await page.locator(".cm-content").focus();
  await receive(page, { type: "noteHealth", id, issues });
}

const rows = (page: Page) => page.locator(".cm-note-health li");
const restores = async (page: Page) => (await sent(page)).filter((m) => (m as { type: string }).type === "restoreFromBackup");

test("a missing file that a backup holds offers Restore, named for the backup's time, and one in no backup does not", async ({ page }) => {
  await open(page, { said: "Restored attachments/pier.png.", failed: false }, { back: false });
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0).locator(".cm-note-health-action")).toHaveText(["Restore", "Remove Link"]);
  await expect(rows(page).nth(1).locator(".cm-note-health-action")).toHaveText(["Remove Link"]);
  await expect(rows(page).nth(2).locator(".cm-note-health-action")).toHaveText(["Restore", "Remove Link"]);
  await expect(rows(page).nth(0).getByRole("button", { name: "Restore" })).toHaveAttribute("title", "From the backup of Today 10:30");
});

test("Restore asks native for the backup's file, says what came back, and drops each row for that file", async ({ page }) => {
  await open(page, { said: "Restored attachments/pier.png.", failed: false }, { back: true });
  await rows(page).nth(2).getByRole("button", { name: "Restore" }).click();
  await expect(page.locator(".toast")).toHaveText("Restored attachments/pier.png.");
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).locator(".cm-note-health-target")).toHaveText(["../attachments/never.png"]);
  expect(await restores(page)).toEqual([{ type: "restoreFromBackup", name: "2026-11-14 10.30.00", path: "attachments/pier.png" }]);
  // The note itself is not edited, so the page holds nothing to save.
  expect(await receive(page, { type: "flush" })).toBeNull();
});

test("a restore that fails keeps every row and says why", async ({ page }) => {
  await open(page, { said: "Margin has no such backup.", failed: true }, { back: false });
  await rows(page).nth(0).getByRole("button", { name: "Restore" }).click();
  await expect(page.locator(".toast")).toHaveText("Margin has no such backup.");
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0).getByRole("button", { name: "Restore" })).toBeEnabled();
});

test("the editor and the preview load the picture again once it is back", async ({ page }) => {
  const state = { back: false };
  await open(page, { said: "Restored attachments/pier.png.", failed: false }, state);
  await receive(page, { type: "setMode", mode: "split" });
  await expect(page.locator(".cm-image-missing")).toHaveText(["Image not found ../attachments/pier.png", "Image not found ../attachments/never.png", "Image not found ../attachments/pier.png"]);
  const pier = page.locator('.preview img[alt="pier"]');
  await expect.poll(() => pier.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(0);
  state.back = true;
  await rows(page).nth(0).getByRole("button", { name: "Restore" }).click();
  await expect(page.locator(".cm-image img")).toHaveCount(2);
  await expect(page.locator(".cm-image-missing")).toHaveText(["Image not found ../attachments/never.png"]);
  await expect.poll(() => pier.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(80);
  await expect.poll(() => page.locator('.preview img[alt="again"]').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(80);
  await expect.poll(() => page.locator('.preview img[alt="map"]').evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth)).toBe(0);
});
