import type { EditorView } from "@codemirror/view";
import { money } from "../ai/proposal";
import type { AIClaudeState, ImageDescribed, ImageToDescribe } from "../bridge/protocol";
import { imageAt, imagePathAt, openImageSheet } from "./image-text";

// M41.7: Describe Image sends the image at the caret to Claude, once its bar says what goes, and
// Claude's alt text and caption fill the Alt text and caption sheet.

/** What the command asks of native and the page. */
export interface DescribeHost {
  /** Claude's prices, set only while Claude is the AI choice. */
  claude(): AIClaudeState | undefined;
  plan(path: string): Promise<ImageToDescribe>;
  describe(path: string): Promise<ImageDescribed>;
  notice(text: string): void;
}

let host: DescribeHost | undefined;

export function connectDescribeImage(next: DescribeHost): void {
  host = next;
}

/** A reply of an alt text and a caption runs under 100 words, so this many tokens out errs high. */
const replyTokens = 150;

const size = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1)} MB`);

/** The bar's words: the file, its size and what it should cost, with thinking billed on top. */
export function describeAsking(plan: { name: string; bytes: number; tokens: number }, { rates, promptBytes = 0 }: AIClaudeState): string {
  const dollars = ((plan.tokens + promptBytes / 4) * rates.input + replyTokens * rates.output) / 1_000_000;
  return `Claude gets ${plan.name}, an image of ${size(plan.bytes)}, an estimated cost of ${money(dollars)}, before thinking.`;
}

/** A destination with a scheme, such as https:, names no file in the notes folder. */
const remote = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Describe Image: the image the caret is in, or the one image on its line. With the on-device model
 * it says it needs Claude, since that model reads no images, and native is asked nothing.
 */
export function describeImage(view: EditorView): void {
  const current = host;
  if (current === undefined) return;
  const image = imageAt(view.state);
  const path = imagePathAt(view.state);
  if (image === null || path === null || path === "") return current.notice("Put the caret on an image that has a path.");
  if (remote.test(path)) return current.notice("Describe Image sends only images in the notes folder.");
  const claude = current.claude();
  if (claude === undefined) return current.notice("Describe Image needs Claude. Choose Claude in Settings, AI.");
  void current.plan(path).then((plan) => {
    if ("problem" in plan) return current.notice(plan.problem);
    openImageSheet(view, image, { sentence: describeAsking(plan, claude), send: () => current.describe(path) });
  });
}
