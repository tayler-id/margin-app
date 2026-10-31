// A test-only page: renders Markdown the way the preview will, sanitized, into #preview.
import { createMarkdown, type ProfileName } from "../../src/flavors/profiles";
import { renderBlocks } from "../../src/preview/blocks";
import { sanitize } from "../../src/preview/sanitize";

const preview = document.getElementById("preview");
Object.assign(window, {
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
