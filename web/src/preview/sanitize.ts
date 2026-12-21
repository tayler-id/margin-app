import DOMPurify, { type Config } from "dompurify";

// The preview's allow-list, applied to rendered Markdown before it reaches the DOM. DOMPurify
// already drops script, event handlers and javascript: URLs. Like GitHub's, this one also drops
// style attributes, which could lay a note's content over the whole preview, and every form
// control but the task checkbox, which could pass for a password field. It lets Margin's own URL
// schemes through.
const config: Config = {
  FORBID_TAGS: ["style", "form", "iframe", "object", "embed", "base", "meta", "link", "frame", "frameset", "textarea", "select", "option", "button", "use"],
  FORBID_ATTR: ["style"],
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|xmpp|margin-file|repo):|#|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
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

DOMPurify.addHook("uponSanitizeElement", (node, data) => {
  if (data.tagName === "input" && (node as Element).getAttribute("type") !== "checkbox") node.parentNode?.removeChild(node);
});

export function sanitize(html: string): string {
  return String(DOMPurify.sanitize(html, config));
}
