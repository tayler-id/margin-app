import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { origin, webRoot } from "./editor-page";

// M39.2 in the built page: Help lists the guide by section, opens a page with its headings beside
// it, goes to the next page, finds a page by search, and opens a heading named in its address.

const types: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

async function openHelp(page: Page, hash = ""): Promise<void> {
  await page.route(`${origin}/**`, async (route) => {
    const path = normalize(decodeURIComponent(new URL(route.request().url()).pathname)).replace(/^\/+/, "");
    if (path.startsWith("..")) return route.fulfill({ status: 403 });
    try {
      await route.fulfill({ status: 200, body: readFileSync(join(webRoot, path)), contentType: types[extname(path)] ?? "application/octet-stream" });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  await page.goto(`${origin}/help.html${hash}`);
}

test("Help lists its sections, opens the first page, and marks it in the sidebar", async ({ page }) => {
  await openHelp(page);
  const sections = page.locator(".help-nav h2");
  await expect(sections.first()).toHaveText("Get started");
  await expect(page.locator(".help-page h1")).toBeVisible();
  await expect(page.locator(".help-page p").first()).toBeVisible();
  await expect(page.locator('.help-nav a[aria-current="page"]')).toHaveCount(1);
});

test("the install commands fit a phone and copy as two lines", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openHelp(page, "#/install");
  const commands = page.locator(".help-page pre").first();
  await expect(commands.locator("code")).toHaveText(/^brew install --cask tayler-id\/margin\/margin\nopen -a Margin\n?$/);
  expect(await commands.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
});

test("a page in the sidebar opens, its headings list beside it, and Next goes to the following page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHelp(page, "#/install");
  await expect(page.locator(".help-page h1")).toHaveText("Install Margin");
  const next = page.locator(".help-steps .help-next");
  const title = (await next.textContent())?.replace(/^Next/, "") ?? "";
  await next.click();
  await expect(page.locator(".help-page h1")).toHaveText(title);
});

test("search lists the pages that hold every word, and Return opens the first", async ({ page }) => {
  await openHelp(page);
  await page.locator(".help-bar input").fill("trash");
  const hits = page.locator(".help-results li");
  await expect(hits.first()).toBeVisible();
  const first = (await hits.first().locator("a").textContent()) ?? "";
  await page.locator(".help-bar input").press("Enter");
  await expect(page.locator(".help-page h1")).toHaveText(first.replace(/ › .*$/, ""));
  await page.locator(".help-bar input").fill("zzzqqq");
  await expect(page.locator(".help-page h1")).toHaveText('No pages hold "zzzqqq"');
});

test("the bar with search stays at the top while a long page scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openHelp(page, "#/schema-blocks");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const bar = await page.locator(".help-bar").boundingBox();
  const search = await page.locator(".help-bar input").boundingBox();
  if (!bar || !search) throw new Error("the bar or its search field has no box");
  expect({ barTop: bar.y, searchShown: search.y >= 0 && search.y + search.height <= bar.y + bar.height }).toEqual({ barTop: 0, searchShown: true });
});

test("On this page marks the part the reader has scrolled to", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await openHelp(page, "#/schema-blocks");
  const third = page.locator(".help-page h2").nth(2);
  const id = await third.getAttribute("id");
  if (!id) throw new Error("the page's third heading has no id");
  await third.evaluate((heading) => window.scrollTo(0, heading.getBoundingClientRect().top + window.scrollY - 80));
  await expect(page.locator('.help-toc a[aria-current="location"]')).toHaveAttribute("href", `#/schema-blocks/${id}`);
});

test("the sidebar shows the open page even when it sits below the sidebar's fold", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  await openHelp(page, "#/troubleshooting");
  const current = page.locator('.help-nav a[aria-current="page"]');
  await expect(current).toHaveText("Troubleshooting");
  await expect(current).toBeInViewport({ ratio: 1 });
});

test("a search hit names the section of the page it opens", async ({ page }) => {
  await openHelp(page);
  await page.locator(".help-bar input").fill("schema.json");
  const hit = page.locator(".help-results li").nth(1);
  const section = (await hit.locator(".help-hit-section").textContent()) ?? "";
  expect(section.length).toBeGreaterThan(0);
  await hit.locator("a").click();
  await expect(page.locator(".help-page .help-kicker")).toHaveText(section);
});

test("in a narrow window the Pages button shows the page list, and choosing a page hides it", async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 800 });
  await openHelp(page, "#/install");
  const list = page.locator(".help-nav");
  await expect(list).toBeHidden();
  await page.locator(".help-menu").click();
  await expect(list).toBeVisible();
  await list.getByRole("link", { name: "Troubleshooting" }).click();
  await expect(page.locator(".help-page h1")).toHaveText("Troubleshooting");
  await expect(list).toBeHidden();
});

test("a table fills the page's width and wraps a long cell", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHelp(page, "#/calc");
  const sizes = await page.locator(".help-table").first().evaluate((box) => {
    const table = box.querySelector("table");
    if (!table) throw new Error("the box holds no table");
    return { box: Math.round(box.clientWidth), table: Math.round(table.getBoundingClientRect().width), scrolls: box.scrollWidth > box.clientWidth };
  });
  expect({ fills: sizes.table >= sizes.box - 1, scrolls: sizes.scrolls }).toEqual({ fills: true, scrolls: false });
});

test("an address that names a heading opens the page at it", async ({ page }) => {
  await openHelp(page, "#/tables");
  const second = page.locator(".help-page h2").nth(1);
  const id = await second.getAttribute("id");
  if (!id) throw new Error("the page's second heading has no id");
  await openHelp(page, `#/tables/${id}`);
  await expect(page.locator(`#${id}`)).toBeInViewport();
});
