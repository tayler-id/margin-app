import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import type { Page } from "@playwright/test";

export const webRoot = join(import.meta.dirname, "..", "..", "App", "Resources", "Web");
export const origin = "https://margin.test";

const types: Record<string, string> = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/**
 * Loads the built editor page from App/Resources/Web, the same files the app ships, with a
 * fake window.webkit bridge that records every message the page posts to native.
 */
export async function openEditorPage(page: Page, options: { rejectSaves?: boolean } = {}): Promise<void> {
  await page.addInitScript((rejectSaves) => {
    const sent: unknown[] = [];
    const postMessage = (message: { type: string }) => {
      sent.push(message);
      return rejectSaves && message.type === "save" ? Promise.reject(new Error("unknown field notes")) : Promise.resolve(null);
    };
    Object.assign(window, { __sent: sent, webkit: { messageHandlers: { margin: { postMessage } } } });
  }, options.rejectSaves ?? false);
  await page.route(`${origin}/**`, async (route) => {
    const path = normalize(decodeURIComponent(new URL(route.request().url()).pathname)).replace(/^\/+/, "");
    if (path.startsWith("..")) return route.fulfill({ status: 403 });
    try {
      const body = readFileSync(join(webRoot, path || "index.html"));
      await route.fulfill({ status: 200, body, contentType: types[extname(path || "index.html")] ?? "application/octet-stream" });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto(`${origin}/index.html`);
}

export function sent(page: Page): Promise<unknown[]> {
  return page.evaluate(() => (window as unknown as { __sent: unknown[] }).__sent);
}

export function receive(page: Page, message: unknown): Promise<unknown> {
  return page.evaluate((m) => (window as unknown as { margin: { receive(m: unknown): unknown } }).margin.receive(m), message);
}
