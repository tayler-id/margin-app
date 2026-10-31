import DOMPurify, { type Config } from "dompurify";

// The preview's allow-list, applied to rendered Markdown before it reaches the DOM. DOMPurify
// already drops script, event handlers and javascript: URLs; this adds the elements its defaults
// keep that a note has no business placing, and lets Margin's own URL schemes through.
const config: Config = {
  FORBID_TAGS: ["style", "form", "iframe", "object", "embed", "base", "meta", "link", "frame", "frameset"],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|xmpp|margin-file):|#|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
};

export function sanitize(html: string): string {
  return String(DOMPurify.sanitize(html, config));
}
