import { mkdirSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { type Page, test } from "@playwright/test";
import { origin, webRoot } from "./editor-page";

// `make help-look`: Margin Help in headless WebKit at each width, at the top of a page and scrolled
// down it, so its layout can be judged without a window on screen.

const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`make help-look needs ${name}`);
  return value;
};

async function serve(page: Page): Promise<void> {
  await page.route(`${origin}/**`, async (route) => {
    const path = normalize(decodeURIComponent(new URL(route.request().url()).pathname)).replace(/^\/+/, "");
    if (path.startsWith("..")) return route.fulfill({ status: 403 });
    try {
      await route.fulfill({ status: 200, body: readFileSync(join(webRoot, path)), contentType: types[extname(path)] ?? "application/octet-stream" });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
}

test("renders Margin Help at each width", async ({ page }) => {
  const out = join(required("HELP_LOOK_OUT"), required("HELP_LOOK_NAME"));
  mkdirSync(out, { recursive: true });
  const slug = required("HELP_LOOK_PAGE");
  const widths = (process.env.HELP_LOOK_WIDTHS || "1440,1100,820,390").split(",").map(Number);
  const search = process.env.HELP_LOOK_SEARCH ?? "";
  await serve(page);
  for (const appearance of (process.env.HELP_LOOK_APPEARANCE || "light,dark").split(",")) {
    if (appearance !== "light" && appearance !== "dark") throw new Error(`APPEARANCE is ${appearance}`);
    await page.emulateMedia({ colorScheme: appearance });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${origin}/help.html#/${slug}`);
      await page.locator(".help-page h1").waitFor();
      await page.screenshot({ path: join(out, `${appearance}-${width}-top.png`) });
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      for (const share of [0.4, 1]) {
        await page.evaluate((y) => window.scrollTo(0, y), Math.round((height - 900) * share));
        await page.waitForTimeout(150);
        await page.screenshot({ path: join(out, `${appearance}-${width}-scrolled-${Math.round(share * 100)}.png`) });
      }
      if (search) {
        await page.locator(".help-bar input").fill(search);
        await page.locator(".help-results li").first().waitFor();
        await page.screenshot({ path: join(out, `${appearance}-${width}-search.png`) });
        await page.locator(".help-bar input").press("Enter");
        await page.waitForTimeout(300);
        await page.screenshot({ path: join(out, `${appearance}-${width}-search-opened.png`) });
      }
    }
  }
});
