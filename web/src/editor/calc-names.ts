import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { namesAbove } from "../calc/evaluate";
import { scopesOf } from "../calc/scope";
import { calcOf } from "../flavors/front-matter";

/** Offers a name declared above the caret in a calc scope once two letters of it are typed (M14.6). */
export function calcNameSource() {
  return (context: CompletionContext): CompletionResult | null => {
    const typed = context.matchBefore(/[A-Za-z][A-Za-z0-9]*/);
    if (!typed || typed.to - typed.from < 2) return null;
    const text = context.state.doc.toString();
    // Most notes hold no calculation, so they skip the scope scan.
    if (!text.includes("calc")) return null;
    const line = context.state.doc.lineAt(context.pos).number - 1;
    const scopes = scopesOf(text, calcOf(text));
    if (!scopes.some((scope) => line >= scope.from && line < scope.to)) return null;
    const prefix = typed.text.toLowerCase();
    const options = namesAbove(text.split(/\r?\n/), scopes, line)
      .filter((name) => name.startsWith(prefix) && name !== prefix)
      .map((name) => ({ label: name, type: "variable" }));
    return options.length > 0 ? { from: typed.from, options, validFor: /^[A-Za-z0-9]*$/ } : null;
  };
}
