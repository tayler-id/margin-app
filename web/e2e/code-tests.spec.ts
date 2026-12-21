import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M35.4: Write Tests for Block proposes a test block under the code, and a test block runs the block
// above it and then its tests as one program. This spec answers for native.
type Sent = { type: string; [key: string]: unknown };

const code = "# Squares\n\n```python\ndef square(n):\n    return n * n\n```\n\nAfter\n";
const tested = "# Squares\n\n```python\ndef square(n):\n    return n * n\n```\n\n```python test\nassert square(3) == 9\n```\n\nAfter\n";

let opened = "";

async function open(page: Page, text: string, options: { aiPrepared?: unknown; reply?: Record<string, unknown> } = {}): Promise<void> {
  opened = text;
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page, options.aiPrepared === undefined ? {} : { aiPrepared: options.aiPrepared });
  await page.evaluate((answer) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const original = margin.postMessage;
    margin.postMessage = (message) => {
      const sent = original(message);
      if (message.type === "runCode") return Promise.resolve(answer);
      return sent;
    };
  }, options.reply ?? { stdout: "", stderr: "", status: 0, stdoutCut: false, stderrCut: false, ms: 84 });
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await receive(page, { type: "setAI", enabled: true });
  await page.locator(".cm-line").first().waitFor();
}

const proposal = (page: Page) => page.getByRole("region", { name: "AI proposal" });
const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);
const result = (page: Page) => page.getByRole("region", { name: "Code result" });
const sheet = (page: Page) => page.getByRole("dialog", { name: "Run Code" });

async function caretIn(page: Page, line: string): Promise<void> {
  await page.locator(".cm-line", { hasText: line }).first().click();
}

async function writeTests(page: Page): Promise<void> {
  await page.keyboard.press("Meta+j");
  await page.getByRole("dialog", { name: "Commands" }).locator(".palette-row", { hasText: "Write Tests for Block" }).click();
  await expect(proposal(page)).toBeVisible();
}

async function reply(page: Page, text: string): Promise<void> {
  await receive(page, { type: "aiText", run: 1, text });
  await receive(page, { type: "aiDone", run: 1, finish: { kind: "done" } });
}

async function noteText(page: Page): Promise<string> {
  const unsaved = (await receive(page, { type: "flush" })) as { text: string } | null;
  if (unsaved) opened = unsaved.text;
  return opened;
}

test("Write Tests for Block sends the block at the caret and proposes a test block under it", async ({ page }) => {
  await open(page, code);
  await caretIn(page, "return n * n");
  await writeTests(page);
  await expect.poll(() => sent(page, "aiRun")).toEqual([{ type: "aiRun", run: 1, command: "ai.writeTests", scope: "section", text: "```python\ndef square(n):\n    return n * n\n```" }]);
  await reply(page, "```python test\nassert square(3) == 9\n```\n");
  await expect(proposal(page)).not.toContainText("Did not parse");
  expect(await noteText(page), "the note waits for Accept").toBe(code);
  await proposal(page).getByRole("button", { name: "Accept All" }).click();
  expect(await noteText(page)).toBe(tested);
});

test("a reply that is not one test block says it did not parse", async ({ page }) => {
  await open(page, code);
  await caretIn(page, "return n * n");
  await writeTests(page);
  await reply(page, "Here are some tests:\n\n```python\nassert square(3) == 9\n```\n");
  await expect(proposal(page)).toContainText("Did not parse");
});

test("a note kept out of AI sends nothing", async ({ page }) => {
  await open(page, code, { aiPrepared: { refusal: "Private is kept out of AI by .margin/ai.json.", context: [] } });
  await caretIn(page, "return n * n");
  await writeTests(page);
  await expect(proposal(page)).toContainText("Private is kept out of AI by .margin/ai.json.");
  expect(await sent(page, "aiRun")).toEqual([]);
});

test("a protected passage in the block goes out as a placeholder", async ({ page }) => {
  await open(page, "```python\nkey = '<!-- margin:protect -->sk-live-1234<!-- /margin:protect -->'\nprint(len(key))\n```\n");
  await caretIn(page, "print(len(key))");
  await writeTests(page);
  await expect.poll(async () => ((await sent(page, "aiRun"))[0] as { text?: string } | undefined)?.text).toBe("```python\nkey = '⟦margin-protected-1⟧'\nprint(len(key))\n```");
});

test("a test block runs the block above it and then its tests, and reads Passed", async ({ page }) => {
  await open(page, tested);
  await caretIn(page, "assert square(3) == 9");
  await page.keyboard.press("Meta+Shift+Enter");
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page).locator(".cm-query-line")).toHaveText("Passed · 84 ms");
  expect(await sent(page, "runCode")).toEqual([{ type: "runCode", run: expect.any(Number), language: "python", text: "def square(n):\n    return n * n\nassert square(3) == 9\n" }]);
});

test("a test run that exits with an error reads Failed with its output", async ({ page }) => {
  await open(page, tested, { reply: { stdout: "", stderr: "AssertionError\n", status: 1, stdoutCut: false, stderrCut: false, ms: 84 } });
  await caretIn(page, "assert square(3) == 9");
  await page.keyboard.press("Meta+Shift+Enter");
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page).locator(".cm-query-line")).toHaveText("Failed · Exit 1 · 84 ms");
  await expect(result(page).locator(".cm-code-err")).toHaveText("AssertionError\n");
});

test("a test block with no block of its language above it says so and runs nothing", async ({ page }) => {
  await open(page, "```js\nconst two = 2;\n```\n\n```python test\nassert True\n```\n");
  await caretIn(page, "assert True");
  await page.keyboard.press("Meta+Shift+Enter");
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page).locator(".cm-query-line")).toHaveText("A Python test block runs the Python block above it, and there is none.");
  expect(await sent(page, "runCode")).toEqual([]);
});
