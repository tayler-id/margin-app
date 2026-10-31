import DOMPurify, { type Config } from "dompurify";

// The preview's allow-list, applied to rendered Markdown before it reaches the DOM. DOMPurify
// already drops script, event handlers and javascript: URLs; this adds the elements its defaults
// keep that a note has no business placing, and lets Margin's own URL schemes through.
const config: Config = {
  FORBID_TAGS: ["style", "form", "iframe", "object", "embed", "base", "meta", "link", "frame", "frameset"],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|xmpp|margin-file):|#|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
};

// DOMPurify drops any id that names a document property, against DOM clobbering, which took the
// id off a heading titled "Links" or "Title" and broke its anchor. Only img, embed, object, form
// and iframe are reachable as document properties by id or name, so an id on any other element
// keeps a slug-shaped value.
const exposedAsDocumentProperties = new Set(["img", "embed", "object", "form", "iframe"]);
DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
  if (data.attrName === "id" && !exposedAsDocumentProperties.has(node.nodeName.toLowerCase()) && /^[\p{L}\p{N}_-]+$/u.test(data.attrValue)) {
    data.forceKeepAttr = true;
  }
});

export function sanitize(html: string): string {
  return String(DOMPurify.sanitize(html, config));
}
