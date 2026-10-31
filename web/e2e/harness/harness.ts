// A test-only page: renders Markdown the way the preview will, sanitized, into #preview.
import { createMarkdown, type ProfileName } from "../../src/flavors/profiles";
import { sanitize } from "../../src/preview/sanitize";

const preview = document.getElementById("preview");
Object.assign(window, {
  renderNote(markdown: string, profile: ProfileName = "all"): string {
    if (!preview) throw new Error("no #preview element");
    preview.innerHTML = sanitize(createMarkdown(profile).render(markdown));
    return preview.innerHTML;
  },
  renderRaw(html: string): void {
    if (!preview) throw new Error("no #preview element");
    preview.innerHTML = html;
  },
});
