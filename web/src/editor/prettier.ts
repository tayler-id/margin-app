import { load } from "js-yaml";
import type { Plugin } from "prettier";
import { globMatches } from "./editorconfig";

// M24.521: Format Code Blocks runs Prettier 3.9.10 over a block whose language Prettier formats,
// with the options Prettier's own resolveConfig would give a file named for the block.

/** The plugin modules a parser needs, as `prettier/plugins/<name>` names them. */
export type PluginName = "babel" | "estree" | "typescript" | "postcss" | "yaml" | "html" | "markdown" | "graphql";

export interface PrettierParser {
  parser: string;
  plugins: readonly PluginName[];
}

/** The nearest Prettier config native found, by its file name, with the note's folder as a path from the config's folder. */
export interface FoundPrettierConfig {
  name: string;
  text: string;
  folder: string;
  problem?: string;
}

export type PrettierOptions = Record<string, unknown>;

const scriptParsers: PrettierParser = { parser: "babel", plugins: ["babel", "estree"] };
const typeParsers: PrettierParser = { parser: "typescript", plugins: ["typescript", "estree"] };
const parsers: Readonly<Record<string, PrettierParser>> = {
  js: scriptParsers,
  javascript: scriptParsers,
  jsx: scriptParsers,
  mjs: scriptParsers,
  cjs: scriptParsers,
  ts: typeParsers,
  typescript: typeParsers,
  tsx: typeParsers,
  mts: typeParsers,
  cts: typeParsers,
  json: { parser: "json", plugins: ["babel", "estree"] },
  jsonc: { parser: "jsonc", plugins: ["babel", "estree"] },
  json5: { parser: "json5", plugins: ["babel", "estree"] },
  css: { parser: "css", plugins: ["postcss"] },
  scss: { parser: "scss", plugins: ["postcss"] },
  less: { parser: "less", plugins: ["postcss"] },
  yaml: { parser: "yaml", plugins: ["yaml"] },
  yml: { parser: "yaml", plugins: ["yaml"] },
  html: { parser: "html", plugins: ["html"] },
  htm: { parser: "html", plugins: ["html"] },
  vue: { parser: "vue", plugins: ["html"] },
  markdown: { parser: "markdown", plugins: ["markdown"] },
  md: { parser: "markdown", plugins: ["markdown"] },
  mdx: { parser: "mdx", plugins: ["markdown"] },
  graphql: { parser: "graphql", plugins: ["graphql"] },
  gql: { parser: "graphql", plugins: ["graphql"] },
};

/** The parser for a block's language, or null for a language Prettier does not format. */
export function prettierParser(language: string): PrettierParser | null {
  return parsers[language.toLowerCase()] ?? null;
}

function whole(text: string | undefined): number | undefined {
  return text !== undefined && /^\d+$/.test(text) && Number(text) > 0 ? Number(text) : undefined;
}

/** Options from .editorconfig's pairs for the block, as Prettier 3.9.10's editorConfigToPrettier makes them. */
export function editorconfigToPrettier(pairs: Readonly<Record<string, string>>): PrettierOptions {
  const result: PrettierOptions = {};
  if (pairs.indent_style === "space") result.useTabs = false;
  else if (pairs.indent_style === "tab" || pairs.indent_size === "tab") result.useTabs = true;
  const size = whole(pairs.indent_size);
  const tab = whole(pairs.tab_width);
  if (result.useTabs === false && size !== undefined) result.tabWidth = size;
  else if (tab !== undefined) result.tabWidth = tab;
  if (pairs.max_line_length === "off") result.printWidth = Number.POSITIVE_INFINITY;
  else if (whole(pairs.max_line_length) !== undefined) result.printWidth = whole(pairs.max_line_length);
  if (pairs.quote_type === "single") result.singleQuote = true;
  else if (pairs.quote_type === "double") result.singleQuote = false;
  const ending = pairs.end_of_line;
  if (ending === "lf" || ending === "crlf" || ending === "cr") result.endOfLine = ending;
  return result;
}

const scripts = /\.(?:js|ts|mjs|mts|cjs|cts)$/;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const list = (value: unknown): string[] => (typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((each): each is string => typeof each === "string") : []);

/** The config's text as Prettier loads its file name: JSON, YAML, or the prettier key of a package file. */
function parsed(name: string, text: string): unknown {
  switch (name) {
    case "package.json":
      return (JSON.parse(text) as Record<string, unknown>).prettier;
    case "package.yaml":
      return (load(text) as Record<string, unknown>).prettier;
    case ".prettierrc.json":
      return JSON.parse(text);
    case ".prettierrc.yml":
    case ".prettierrc.yaml":
      return load(text);
    default:
      try {
        return JSON.parse(text);
      } catch {
        return load(text);
      }
  }
}

/**
 * The options a config gives `fileName` in the note's folder, its overrides applied in order when
 * one of their globs matches the file's path from the config's folder and none of their excludes
 * does, as Prettier's mergeOverrides does. A glob with no slash matches the file's name at any depth.
 */
export function configOptions(found: FoundPrettierConfig, fileName: string): { options: PrettierOptions } | { problem: string } {
  if (found.problem !== undefined) return { problem: found.problem };
  if (scripts.test(found.name)) return { problem: `Margin does not run ${found.name}.` };
  if (found.name.endsWith(".json5") || found.name.endsWith(".toml")) return { problem: `Margin does not read ${found.name}.` };
  let config: unknown;
  try {
    config = parsed(found.name, found.text);
  } catch {
    return { problem: `Margin could not read ${found.name}.` };
  }
  if (typeof config === "string") return { problem: `${found.name} names the shared config ${config}, which Margin does not load.` };
  if (!isObject(config)) return { problem: `Margin could not read ${found.name}.` };
  const { overrides, ...options } = config;
  const path = found.folder === "" ? fileName : `${found.folder}/${fileName}`;
  for (const override of Array.isArray(overrides) ? overrides : []) {
    if (!isObject(override) || !isObject(override.options)) continue;
    const matched = list(override.files).some((glob) => globMatches(glob, path));
    const excluded = list(override.excludeFiles).some((glob) => globMatches(glob, path));
    if (matched && !excluded) Object.assign(options, override.options);
  }
  return { options };
}

/**
 * .editorconfig's options under the config's, as Prettier merges them. The note keeps its own line
 * endings, which native writes, and a config's plugins and parser are not loaded.
 */
export function prettierOptions(pairs: Readonly<Record<string, string>>, config: PrettierOptions): PrettierOptions {
  const { plugins: _plugins, parser: _parser, filepath: _filepath, ...rest } = { ...editorconfigToPrettier(pairs), ...config };
  return { ...rest, endOfLine: "lf" };
}

/** Each plugin module, loaded on first use, as Shiki's languages are. */
const loaders: Readonly<Record<PluginName, () => Promise<Plugin>>> = {
  babel: () => import("prettier/plugins/babel"),
  estree: () => import("prettier/plugins/estree") as Promise<Plugin>,
  typescript: () => import("prettier/plugins/typescript"),
  postcss: () => import("prettier/plugins/postcss"),
  yaml: () => import("prettier/plugins/yaml"),
  html: () => import("prettier/plugins/html"),
  markdown: () => import("prettier/plugins/markdown"),
  graphql: () => import("prettier/plugins/graphql"),
};

/** The code as Prettier writes it, without the final newline a block's closing fence stands for, or Prettier's first line of why it could not. */
export async function runPrettier(code: string, parser: PrettierParser, options: PrettierOptions): Promise<{ text: string } | { problem: string }> {
  const [{ format }, plugins] = await Promise.all([import("prettier/standalone"), Promise.all(parser.plugins.map((name) => loaders[name]()))]);
  try {
    const text = await format(code, { ...options, parser: parser.parser, plugins });
    return { text: text.replace(/\n$/, "") };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { problem: message.split("\n")[0] ?? message };
  }
}
