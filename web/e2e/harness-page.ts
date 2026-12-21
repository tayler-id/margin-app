import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import type { Page } from "@playwright/test";
import { build } from "vite";
import { wasmBase64 } from "../../tools/wasm-base64.mjs";

const csp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' margin-file: data: https:; media-src margin-file:; font-src 'self'; connect-src 'none'; frame-src margin-plugin: 'self'";

/** Builds the render harness into `build/<name>`. Each spec file passes its own name, since workers run spec files at once. */
export async function buildHarness(name: string): Promise<string> {
  const out = join(import.meta.dirname, "..", "..", "build", name);
  await build({ root: join(import.meta.dirname, "harness"), base: "./", logLevel: "silent", plugins: [wasmBase64()], build: { outDir: out, emptyOutDir: true } });
  return out;
}

/** Serves a harness build with the app's CSP as a header too, as the scheme handler does. */
export async function openHarness(page: Page, out: string): Promise<void> {
  await page.route("https://harness.test/**", async (route) => {
    const path = normalize(new URL(route.request().url()).pathname).replace(/^\/+/, "") || "index.html";
    try {
      const body = readFileSync(join(out, path));
      const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[extname(path)] ?? "application/octet-stream";
      await route.fulfill({ body, contentType: type, headers: { "Content-Security-Policy": csp } });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto("https://harness.test/index.html");
  await page.waitForFunction(() => "renderNote" in window);
}
