import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { profileNames } from "../src/flavors/names";
import { parseSpecExamples } from "../src/flavors/spec-examples";
import { buildHarness, openHarness } from "./harness-page";

const web = join(import.meta.dirname, "..");
const spec = (file: string) => parseSpecExamples(readFileSync(join(web, "spec", file), "utf8")).map((example) => example.markdown);
const fixtures = readdirSync(join(web, "fixtures", "flavors"), { recursive: true, encoding: "utf8" })
  .filter((path) => path.endsWith(".md"))
  .map((path) => readFileSync(join(web, "fixtures", "flavors", path), "utf8"));
const sources = [...spec("commonmark-0.31.2.txt"), ...spec("cmark-gfm-extensions-0.29.0.gfm.13.txt"), ...fixtures];

let out = "";
test.beforeAll(async () => {
  out = await buildHarness("harness-blocks");
});

test("each preview block, sanitized and parsed on its own in WebKit, gives the nodes it has inside the whole note, for every spec example and fixture under every profile", async ({ page }) => {
  expect(sources.length).toBeGreaterThan(700);
  await openHarness(page, out);
  const mismatches: string[] = [];
  for (const profile of profileNames) {
    const failed = await page.evaluate(({ sources, profile }) => (window as unknown as { blockParity(s: string[], p: string): string[] }).blockParity(sources, profile), { sources, profile });
    mismatches.push(...failed.map((source) => `${profile}: ${JSON.stringify(source)}`));
  }
  expect(mismatches).toEqual([]);
});
