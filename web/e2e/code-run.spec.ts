import { expect, test, type Page } from "@playwright/test";
import { openEditorPage, receive } from "./editor-page";

// M35.3: a code block runs only on ⌘⇧↩ or its Run button, asks once a note in a session, and its
// output draws under the block and never enters the note. This spec answers for native.
type Sent = { type: string; [key: string]: unknown };

const note = "Before\n\n```python\nprint(6 * 7)\n```\n\nBetween\n\n```js\nprint(1)\n```\n\nAfter\n";

async function open(page: Page, text: string = note, reply: Record<string, unknown> | null = { stdout: "42\n", stderr: "", status: 0, stdoutCut: false, stderrCut: false, ms: 84 }): Promise<void> {
  await page.setViewportSize({ width: 760, height: 640 });
  await openEditorPage(page);
  await page.evaluate((answer) => {
    const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
    const original = margin.postMessage;
    margin.postMessage = (message) => {
      const sent = original(message);
      // A null answer is a run that never ends, so Esc has one to stop.
      if (message.type === "runCode") return answer === null ? new Promise(() => {}) : Promise.resolve(answer);
      return sent;
    };
  }, reply);
  await receive(page, { type: "openDocument", id: "A.md", epoch: 1, text, profile: "all" });
  await page.locator(".cm-line").first().waitFor();
}

const sent = (page: Page, type: string) => page.evaluate((wanted) => (window as unknown as { __sent: Sent[] }).__sent.filter((message) => message.type === wanted), type);
const runs = (page: Page) => sent(page, "runCode");
const sheet = (page: Page) => page.getByRole("dialog", { name: "Run Code" });
const result = (page: Page) => page.getByRole("region", { name: "Code result" });
const press = (page: Page): Promise<void> => page.keyboard.press("Meta+Shift+Enter");
/** Null when the note holds nothing typed since it opened. */
const unsaved = (page: Page) => receive(page, { type: "flush" });

async function caretIn(page: Page, line: string): Promise<void> {
  await page.locator(".cm-line", { hasText: line }).first().click();
}

test("nothing runs on open", async ({ page }) => {
  await open(page);
  await page.waitForTimeout(800);
  expect(await runs(page)).toEqual([]);
});

test("the first run in a note asks, names the language and what the code may do, and Run sends the block", async ({ page }) => {
  await open(page);
  await caretIn(page, "print(6 * 7)");
  await press(page);
  await expect(sheet(page)).toContainText("Run Python code?");
  await expect(sheet(page)).toContainText("It runs on this Mac. It can read your files, write only in a temporary folder that goes after the run, and reach no network.");
  expect(await runs(page)).toEqual([]);
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page)).toContainText("Exit 0 · 84 ms");
  await expect(result(page)).toContainText("42");
  const [run] = await runs(page);
  expect(run).toEqual({ type: "runCode", run: expect.any(Number), language: "python", text: "print(6 * 7)\n" });
  expect(await unsaved(page), "the output never entered the note").toBeNull();
});

test("a second run in the same note does not ask again", async ({ page }) => {
  await open(page);
  await caretIn(page, "print(6 * 7)");
  await press(page);
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page)).toHaveCount(1);
  await caretIn(page, "print(1)");
  await press(page);
  await expect(sheet(page)).toHaveCount(0);
  await expect(result(page)).toHaveCount(2);
  expect((await runs(page)).map((run) => run.language)).toEqual(["python", "javascript"]);
});

test("Cancel runs nothing, and the sheet holds the focus on Cancel so Return runs nothing", async ({ page }) => {
  await open(page);
  await caretIn(page, "print(6 * 7)");
  await press(page);
  await page.keyboard.press("Enter");
  await expect(sheet(page)).toHaveCount(0);
  await press(page);
  await sheet(page).getByRole("button", { name: "Cancel" }).click();
  await page.waitForTimeout(200);
  expect(await runs(page)).toEqual([]);
});

test("each runnable block has its own Run button, and a block in another language has none", async ({ page }) => {
  await open(page, `${note}\n\`\`\`ruby\nputs 1\n\`\`\`\n`);
  await expect(page.getByRole("button", { name: "Run" })).toHaveCount(2);
  await page.getByRole("button", { name: "Run" }).nth(1).click();
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page)).toHaveCount(1);
  expect((await runs(page)).map((run) => run.text)).toEqual(["print(1)\n"]);
});

test("Esc stops a run that is going on", async ({ page }) => {
  await open(page, note, null);
  await caretIn(page, "print(6 * 7)");
  await press(page);
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page)).toContainText("Running. Esc stops it.");
  await page.keyboard.press("Escape");
  const [run] = await runs(page);
  expect(await sent(page, "stopCode")).toEqual([{ type: "stopCode", run: run?.run }]);
});

test("a run's error output, exit status and cut notes show, and a missing interpreter says how to get it", async ({ page }) => {
  await open(page, note, { stdout: "partial", stderr: "Traceback\nValueError\n", status: 1, stdoutCut: true, stderrCut: false, ms: 1250 });
  await caretIn(page, "print(6 * 7)");
  await press(page);
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page).locator(".cm-query-line")).toHaveText("Exit 1 · 1.3 s");
  await expect(result(page)).toContainText("Output cut at 256 KB.");
  await expect(result(page).locator(".cm-code-err")).toHaveText("Traceback\nValueError\n");
  await open(page, note, { problem: "Python needs the Command Line Tools. Run xcode-select --install in Terminal." });
  await caretIn(page, "print(6 * 7)");
  await press(page);
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page).locator(".cm-query-line")).toHaveText("Python needs the Command Line Tools. Run xcode-select --install in Terminal.");
});

test("nothing runs from the preview, which has no Run", async ({ page }) => {
  await open(page);
  await receive(page, { type: "setMode", mode: "preview" });
  const preview = page.locator("article.preview");
  await expect(preview.locator("pre").first()).toBeVisible();
  await expect(preview.getByRole("button", { name: "Run" })).toHaveCount(0);
  await preview.locator("pre").first().click();
  await press(page);
  await page.waitForTimeout(300);
  expect(await runs(page)).toEqual([]);
});

test("⌘⇧↩ outside a block runs nothing", async ({ page }) => {
  await open(page);
  await caretIn(page, "Between");
  await press(page);
  await page.waitForTimeout(300);
  await expect(sheet(page)).toHaveCount(0);
  expect(await runs(page)).toEqual([]);
});

test("M35.F2: a second press while the sheet is open opens no second sheet", async ({ page }) => {
  await open(page);
  await caretIn(page, "print(6 * 7)");
  await press(page);
  await expect(sheet(page)).toHaveCount(1);
  await page.locator(".cm-content").evaluate((node) => node.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, shiftKey: true, bubbles: true })));
  await page.waitForTimeout(200);
  await expect(sheet(page)).toHaveCount(1);
});

test("M35.F2: a note that changes while the sheet is open runs the block as it is now, and the result lands under it", async ({ page }) => {
  await open(page);
  await caretIn(page, "print(6 * 7)");
  await press(page);
  await receive(page, { type: "applyExternalText", id: "A.md", text: note.replace("Before\n", "Before\n\nA line added outside Margin.\n\nAnd one more.\n").replace("print(6 * 7)", "print(6 * 8)") });
  await sheet(page).getByRole("button", { name: "Run" }).click();
  await expect(result(page)).toHaveCount(1);
  expect((await runs(page)).map((run) => run.text)).toEqual(["print(6 * 8)\n"]);
  await expect(page.locator(".cm-query-block").locator("xpath=preceding-sibling::*[1]")).toHaveText("```");
});

// Draws a block and its result in both themes into build/look/ for the box's evidence. Runs only with CODE_LOOK=1.
test("look: a block's result in light and dark", async ({ page }) => {
  test.skip(process.env.CODE_LOOK !== "1", "the look runs by hand");
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, "Squares\n\n```python\nfor n in range(1, 4):\n    print(n, n * n)\nraise ValueError('done')\n```\n\nAfter\n", { stdout: "1 1\n2 4\n3 9\n", stderr: "Traceback (most recent call last):\n  File \"main.py\", line 3, in <module>\nValueError: done\n", status: 1, stdoutCut: false, stderrCut: false, ms: 41 });
    await expect(page.locator(".cm-query-run")).toHaveCount(1);
    await caretIn(page, "for n in range");
    await press(page);
    await expect(page.locator(".cm-query-run")).toHaveCount(1);
    await sheet(page).getByRole("button", { name: "Run" }).click();
    await expect(result(page)).toContainText("Exit 1 · 41 ms");
    await page.locator(".cm-editor").screenshot({ path: `../build/look/code-run-${scheme}.png` });
  }
});
