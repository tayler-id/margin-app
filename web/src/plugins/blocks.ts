import type { PluginAnswer } from "./host";

/**
 * M32.5: a fenced block of a language a plugin that is on draws, drawn in the preview by that
 * plugin. Its drawing goes through the preview's own sanitizer, so it carries no script, and a
 * block whose plugin has a problem stays as code. The preview's highlighter and its cache leave a
 * claimed language alone, so the plugin's drawing is the only one.
 */
export interface BlockDrawers {
  /** The plugin that draws a language, when one that is on does. */
  drawer(language: string): string | undefined;
  /** Whether a plugin's frame has said it is ready, so a problem it gives comes from running. */
  started(name: string): boolean;
  call(name: string, kind: "block", id: string, text: string): Promise<PluginAnswer>;
}

/** Drawings already sanitized, by plugin, language and source, so a pass over the same note asks no plugin again. Null is a block its plugin ran and failed on (M32.F2). */
const drawn = new Map<string, string | null>();
const kept = 64;

/** Drops every drawing, as the page does whenever the plugins that are on change. */
export function forgetPluginBlocks(): void {
  drawn.clear();
}

function keep(key: string, html: string | null): void {
  drawn.set(key, html);
  const oldest = drawn.keys().next().value;
  if (drawn.size > kept && oldest !== undefined) drawn.delete(oldest);
}

export async function drawPluginBlocks(root: Element, drawers: BlockDrawers, clean: (html: string) => string): Promise<void> {
  const jobs = [...root.querySelectorAll<HTMLElement>("pre > code[class*='language-']")].flatMap((code) => {
    const language = /(?:^|\s)language-(\S+)/.exec(code.className)?.[1];
    const name = language === undefined ? undefined : drawers.drawer(language);
    const pre = code.parentElement;
    return language && name && pre ? [{ code, pre, language, name, source: code.textContent ?? "" }] : [];
  });
  // Each block is asked at once, so a plugin slow on every block costs one wait, not one a block.
  await Promise.all(
    jobs.map(async ({ code, pre, language, name, source }) => {
      const key = `${name}\n${language}\n${source}`;
      let html = drawn.get(key);
      if (html === undefined) {
        // A plugin that had not started never ran, so its block is asked again once it has. One that
        // timed out is started again before its answer comes, so this is read before the call.
        const ran = drawers.started(name);
        const answer = await drawers.call(name, "block", language, source);
        if ("problem" in answer) {
          if (ran) keep(key, null);
          return;
        }
        html = clean(answer.text);
        keep(key, html);
      }
      if (html === null || !root.contains(pre) || code.parentElement !== pre || code.textContent !== source) return;
      const block = document.createElement("div");
      block.className = "plugin-block";
      block.setAttribute("data-plugin", name);
      const line = pre.getAttribute("data-source-line") ?? code.getAttribute("data-source-line");
      if (line !== null) block.setAttribute("data-source-line", line);
      block.innerHTML = html;
      pre.replaceWith(block);
    }),
  );
}
