import Markdown, { type MarkdownIt } from "markdown-it";

/** The markdown-it instance for a profile. Only CommonMark exists until M5.2 adds the rest. */
export function createMarkdown(profile: "commonmark"): MarkdownIt {
  const md = new Markdown(profile);
  // markdown-it writes an empty block quote as <blockquote></blockquote>; the spec has a newline inside.
  md.renderer.rules.blockquote_open = (tokens, idx, options, _env, self) => {
    const html = self.renderToken(tokens, idx, options);
    return html.endsWith("\n") ? html : `${html}\n`;
  };
  return md;
}
