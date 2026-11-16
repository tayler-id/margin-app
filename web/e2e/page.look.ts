import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { test } from "@playwright/test";
import { openEditorPage, origin, receive } from "./editor-page";

const required = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error(`make look needs ${name}`);
  return value;
};

// The glass and the native chrome do not draw here, so a solid backdrop stands in for them.
test("renders a note on the editor page", async ({ page }) => {
  const appearance = required("LOOK_APPEARANCE");
  if (appearance !== "light" && appearance !== "dark") throw new Error(`APPEARANCE is ${appearance}`);
  await page.emulateMedia({ colorScheme: appearance });
  await page.setViewportSize({ width: Number(required("LOOK_WIDTH")), height: Number(required("LOOK_HEIGHT")) });
  // WebKit here has no margin-file handler, so the files beside the note answer its images, as native's handler does.
  const folder = dirname(required("LOOK_NOTE"));
  await page.addInitScript(() => {
    const property = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src");
    if (!property?.set || !property.get) throw new Error("no src property");
    const { get, set } = property;
    const served = (value: string) => value.replace("margin-file:///", `${location.origin}/__files/`);
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      get() {
        return get.call(this);
      },
      set(value: string) {
        set.call(this, served(value));
      },
    });
    const setAttribute = HTMLImageElement.prototype.setAttribute;
    HTMLImageElement.prototype.setAttribute = function (name: string, value: string) {
      setAttribute.call(this, name, name === "src" ? served(value) : value);
    };
  });
  await openEditorPage(page);
  await page.route(`${origin}/__files/**`, async (route) => {
    const file = resolve(folder, decodeURIComponent(new URL(route.request().url()).pathname.replace("/__files/", "")));
    if (!file.startsWith(folder + sep) || !existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({ status: 200, path: file });
  });
  // ROWS=<file> answers a base's evaluateBase with the rows in that file, as native would.
  if (process.env.LOOK_ROWS) {
    const rows: unknown = JSON.parse(readFileSync(process.env.LOOK_ROWS, "utf8"));
    await page.evaluate((answer) => {
      const margin = (window as unknown as { webkit: { messageHandlers: { margin: { postMessage(message: { type: string }): unknown } } } }).webkit.messageHandlers.margin;
      const previous = margin.postMessage;
      margin.postMessage = (message) => (message.type === "evaluateBase" ? Promise.resolve(answer) : previous(message));
    }, rows);
  }
  if (process.env.LOOK_HIDE) {
    // LOOK_WITHOUT turns Edit Without Marks on as well (M33.2).
    await receive(page, { type: "setSettings", settings: { profile: "all", fontFamily: "system", fontSize: 15, maxLineWidth: 72, lineNumbers: false, spellCheck: false, remoteImages: false, hideSyntax: true, editWithoutMarks: Boolean(process.env.LOOK_WITHOUT) } });
  }
  const text = readFileSync(required("LOOK_NOTE"), "utf8");
  // CARET=end puts the caret at the note's end, where a calc note's footer total shows. Any other
  // CARET is text the note holds, and the caret goes after its first place.
  const wanted = process.env.LOOK_CARET;
  if (wanted && wanted !== "end" && !text.includes(wanted)) throw new Error(`the note does not hold CARET's text, ${wanted}`);
  const at = wanted === "end" ? text.length : wanted ? text.indexOf(wanted) + wanted.length : undefined;
  const caret = at === undefined ? {} : { selection: { anchor: at, head: at } };
  await receive(page, { type: "openDocument", id: "Note.md", epoch: 1, text, profile: "all", ...caret });
  // MODE=preview or split shows the rendered note.
  if (process.env.LOOK_MODE) await receive(page, { type: "setMode", mode: process.env.LOOK_MODE });
  await page.addStyleTag({ content: `html { background: ${appearance === "dark" ? "#1f1f21" : "#fbfbfa"}; }` });
  // In preview mode the editor is hidden, so this waits for its lines to exist, not to show.
  await page.locator(".cm-line").first().waitFor({ state: process.env.LOOK_MODE === "preview" ? "attached" : "visible" });
  // COMMAND=<name> runs an editor command, as native's menu does, such as one that opens a sheet.
  if (process.env.LOOK_COMMAND) {
    await page.locator(".cm-content").focus();
    await receive(page, { type: "runCommand", name: process.env.LOOK_COMMAND });
  }
  // TYPE=<text> is typed at the caret, which opens a list that typing opens, such as the slash menu.
  // The editor puts its caret in the page a moment after it takes the keys, and a key before that is lost.
  if (process.env.LOOK_TYPE) {
    await page.locator(".cm-content").focus();
    await page.waitForFunction(() => {
      const selection = getSelection();
      return selection !== null && selection.rangeCount > 0 && document.querySelector(".cm-content")?.contains(selection.anchorNode) === true;
    });
    await page.keyboard.type(process.env.LOOK_TYPE);
    const typed = (await receive(page, { type: "flush" })) as { text: string } | null;
    if (!typed?.text.includes(process.env.LOOK_TYPE)) throw new Error(`the note did not take TYPE's text, ${process.env.LOOK_TYPE}`);
  }
  // WAIT=<selector> is something the picture must show, such as an image that loads late. The look fails without it.
  if (process.env.LOOK_WAIT) await page.locator(process.env.LOOK_WAIT).first().waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(required("LOOK_OUT"), `${required("LOOK_NAME")}.png`) });
});
