// A test-only page: renders Markdown the way the preview will, sanitized, into #preview.
import { createMarkdown, type ProfileName } from "../../src/flavors/profiles";
import { renderBlocks } from "../../src/preview/blocks";
import { sanitize } from "../../src/preview/sanitize";
import { drawPluginBlocks, forgetPluginBlocks } from "../../src/plugins/blocks";

const preview = document.getElementById("preview");
Object.assign(window, {
  /** M32.5: one block drawn by a stand-in plugin that answers `drawing`, through the preview's real sanitizer. */
  async drawPluginBlock(source: string, drawing: string): Promise<string> {
    if (!preview) throw new Error("no #preview element");
    forgetPluginBlocks();
    preview.innerHTML = `<pre><code class="language-chart">${source}</code></pre>`;
    await drawPluginBlocks(preview, { drawer: () => "charts", started: () => true, call: () => Promise.resolve({ text: drawing }) }, sanitize);
    const block = preview.querySelector(".plugin-block");
    if (!block) throw new Error("the plugin's block was not drawn");
    return block.innerHTML;
  },
  renderNote(markdown: string, profile: ProfileName = "all"): string {
    if (!preview) throw new Error("no #preview element");
    preview.innerHTML = sanitize(createMarkdown(profile).render(markdown));
    return preview.innerHTML;
  },
  /** The sources whose blocks, each sanitized and parsed on its own, give other nodes than the whole note does. */
  blockParity(sources: string[], profile: ProfileName): string[] {
    const md = createMarkdown(profile);
    return sources.filter((source) => {
      const whole = document.createElement("div");
      whole.innerHTML = sanitize(md.render(source));
      const parts = document.createElement("div");
      for (const block of renderBlocks(md, source)) {
        const holder = document.createElement("div");
        holder.innerHTML = sanitize(block);
        parts.append(...holder.childNodes);
      }
      return parts.innerHTML !== whole.innerHTML;
    });
  },
  renderRaw(html: string): void {
    if (!preview) throw new Error("no #preview element");
    preview.innerHTML = html;
  },
});
