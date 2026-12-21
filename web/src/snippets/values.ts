import type { VariableName } from "./parse";

const two = (n: number): string => String(n).padStart(2, "0");

/**
 * What a snippet's variables print: the note's title, and the date and time on the reader's clock.
 * `$CLIPBOARD` is empty here. The page cannot read the clipboard outside a paste, so the engine
 * asks native for it when a snippet prints it.
 */
export function snippetValues(title: string, now: Date): Record<VariableName, string> {
  return {
    TITLE: title,
    DATE: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
    TIME: `${two(now.getHours())}:${two(now.getMinutes())}`,
    CLIPBOARD: "",
  };
}
