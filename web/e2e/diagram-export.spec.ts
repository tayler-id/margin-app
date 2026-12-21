import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M24.14: native asks the page for the diagram at the caret as a file. The page draws it again
// with the Mermaid it ships, in the neutral theme and with labels as SVG text, and answers with
// an SVG that stands alone.

interface Diagram {
  name: string;
  svg: string;
  width: number;
  height: number;
}

async function open(page: Page, text: string, caret: number, id = "Plans/Launch.md"): Promise<void> {
  await page.setViewportSize({ width: 760, height: 700 });
  await openEditorPage(page);
  await receive(page, { type: "openDocument", id, epoch: 1, text, profile: "all", selection: { anchor: caret, head: caret } });
  await page.locator(".cm-line").first().waitFor();
}

const asked = async (page: Page) => (await receive(page, { type: "renderDiagram" })) as Diagram | null;

/** What a file's SVG holds, read as the XML a file is. */
const read = (page: Page, svg: string) =>
  page.evaluate((text) => {
    const parsed = new DOMParser().parseFromString(text, "image/svg+xml");
    const root = parsed.documentElement;
    return {
      root: root.nodeName,
      broken: parsed.querySelector("parsererror") !== null,
      namespace: root.namespaceURI,
      width: root.getAttribute("width"),
      height: root.getAttribute("height"),
      viewBox: (root.getAttribute("viewBox") ?? "").split(/\s+/).slice(2).join(" "),
      maxWidth: (root as unknown as SVGSVGElement).style?.maxWidth ?? "",
      foreign: parsed.querySelectorAll("foreignObject").length,
      texts: [...parsed.querySelectorAll("text")].map((node) => (node.textContent ?? "").trim()).filter((words) => words !== ""),
    };
  }, svg);

const flow = "```mermaid\nflowchart TD\n    A[Start] --> B{Ready?}\n    B -->|Yes| C[Ship it]\n    B -->|No| D[Fix it]\n    D --> B\n```";
const sequence = "```mermaid\nsequenceDiagram\n    participant A as Client\n    participant B as Server\n    A->>B: Request\n    B-->>A: Response\n```";
const tables = "```sql\nCREATE TABLE customers (id int PRIMARY KEY, name text);\nCREATE TABLE orders (id int PRIMARY KEY, customer_id int REFERENCES customers(id));\n```";

test("the diagram at the caret comes back as an SVG that stands alone, with its labels as text", async ({ page }) => {
  const text = `# Launch\n\n${flow}\n`;
  await open(page, text, text.indexOf("Ready"));
  const diagram = await asked(page);
  expect(diagram?.name).toBe("Launch diagram");
  const file = await read(page, diagram?.svg ?? "");
  expect({ root: file.root, broken: file.broken, namespace: file.namespace, foreign: file.foreign, maxWidth: file.maxWidth }).toEqual({ root: "svg", broken: false, namespace: "http://www.w3.org/2000/svg", foreign: 0, maxWidth: "" });
  // The size is on the SVG, the same numbers as its viewBox and as the reply.
  expect(`${file.width} ${file.height}`).toBe(file.viewBox);
  expect(`${diagram?.width} ${diagram?.height}`).toBe(file.viewBox);
  expect(diagram?.width).toBeGreaterThan(100);
  expect(diagram?.height).toBeGreaterThan(100);
  expect(file.texts.sort()).toEqual(["Fix it", "No", "Ready?", "Ship it", "Start", "Yes"]);
  await expect(page.locator(".toast")).toHaveCount(0);
  // The words on a line sit on a solid box, as the preview's do, so the line does not run through them.
  const boxes = await page.evaluate((text) => {
    const holder = document.createElement("div");
    holder.innerHTML = text;
    document.body.append(holder);
    const read = [...holder.querySelectorAll(".edgeLabel rect")].map((box) => getComputedStyle(box).opacity);
    holder.remove();
    return read;
  }, diagram?.svg ?? "");
  // Yes and No each have one. The lines with no words have none.
  expect(boxes).toEqual(["1", "1"]);
});

test("a file's diagram is drawn in the neutral theme in the dark appearance too", async ({ page }) => {
  const text = `# Launch\n\n${sequence}\n`;
  await page.emulateMedia({ colorScheme: "light" });
  await open(page, text, text.indexOf("Client"));
  const light = await asked(page);
  await page.emulateMedia({ colorScheme: "dark" });
  const dark = await asked(page);
  // A theme is the style sheet Mermaid writes into the drawing, under the drawing's own numbered id.
  const theme = (svg: string | undefined) => /<style[^>]*>([\s\S]*?)<\/style>/.exec((svg ?? "").replace(/margin-mermaid-\d+/g, "margin-mermaid"))?.[1] ?? "";
  expect(theme(light?.svg).length).toBeGreaterThan(1000);
  expect(theme(dark?.svg)).toBe(theme(light?.svg));
});

test("exporting leaves the preview's own drawing as it was, with its HTML labels", async ({ page }) => {
  const text = `# Launch\n\n${flow}\n`;
  await open(page, text, text.indexOf("Ready"));
  await asked(page);
  await receive(page, { type: "setMode", mode: "split" });
  const shown = page.locator("article.preview .mermaid-diagram svg");
  await expect(shown).toHaveCount(1, { timeout: 10000 });
  expect(await shown.locator("foreignObject").count()).toBeGreaterThan(0);
  // And asking again while the preview shows it changes nothing there.
  const before = await shown.evaluate((svg) => svg.outerHTML);
  expect((await asked(page))?.name).toBe("Launch diagram");
  expect(await shown.evaluate((svg) => svg.outerHTML)).toBe(before);
});

test("a sql block's tables come back as their entity relationship diagram", async ({ page }) => {
  const text = `# Shop\n\n${tables}\n`;
  await open(page, text, text.indexOf("orders"), "Shop.md");
  const diagram = await asked(page);
  expect(diagram?.name).toBe("Shop diagram");
  const file = await read(page, diagram?.svg ?? "");
  expect(file.broken).toBe(false);
  expect(file.foreign).toBe(0);
  expect(file.texts).toEqual(expect.arrayContaining(["customers", "orders", "customer_id"]));
});

test("with several diagrams the caret picks one, and the file's name says which", async ({ page }) => {
  const text = `# Launch\n\n${flow}\n\n${sequence}\n`;
  await open(page, text, text.indexOf("Server"));
  const second = await asked(page);
  expect(second?.name).toBe("Launch diagram 2");
  expect((await read(page, second?.svg ?? "")).texts).toEqual(expect.arrayContaining(["Client", "Server", "Request", "Response"]));
});

test("with the caret in no block and several diagrams, a notice asks for the caret and nothing comes back", async ({ page }) => {
  const text = `# Launch\n\n${flow}\n\n${sequence}\n`;
  await open(page, text, 3);
  expect(await asked(page)).toBeNull();
  await expect(page.locator(".toast")).toHaveText("Put the caret in the diagram's block, then export it.");
});

test("a note with no diagram says so", async ({ page }) => {
  await open(page, "# Launch\n\nJust words.\n", 3);
  expect(await asked(page)).toBeNull();
  await expect(page.locator(".toast")).toHaveText("This note has no diagram to export.");
});

test("a diagram Mermaid cannot read says what Mermaid said", async ({ page }) => {
  const text = "# Launch\n\n```mermaid\nflowchart TD\n    A[Start --> B\n```\n";
  await open(page, text, text.indexOf("Start"));
  expect(await asked(page)).toBeNull();
  // Mermaid 12.2 says line 3 for this text.
  await expect(page.locator(".toast")).toHaveText("Mermaid could not draw this diagram. Parse error on line 3.");
});
