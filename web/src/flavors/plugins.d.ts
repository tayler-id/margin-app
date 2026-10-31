// Plugins that ship no types. Each is a markdown-it plugin function.
declare module "markdown-it-footnote" {
  const plugin: (md: import("markdown-it").MarkdownIt) => void;
  export default plugin;
}
declare module "markdown-it-mark" {
  const plugin: (md: import("markdown-it").MarkdownIt) => void;
  export default plugin;
}
declare module "markdown-it-sup" {
  const plugin: (md: import("markdown-it").MarkdownIt) => void;
  export default plugin;
}
declare module "markdown-it-sub" {
  const plugin: (md: import("markdown-it").MarkdownIt) => void;
  export default plugin;
}
declare module "markdown-it-deflist" {
  const plugin: (md: import("markdown-it").MarkdownIt) => void;
  export default plugin;
}
declare module "markdown-it-abbr" {
  const plugin: (md: import("markdown-it").MarkdownIt) => void;
  export default plugin;
}
declare module "markdown-it-ins" {
  const plugin: (md: import("markdown-it").MarkdownIt) => void;
  export default plugin;
}
declare module "markdown-it-emoji" {
  export const full: (md: import("markdown-it").MarkdownIt, options?: { shortcuts?: Record<string, string[]> }) => void;
}
