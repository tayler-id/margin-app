import type { VariableName } from "./parse";

const two = (n: number): string => String(n).padStart(2, "0");

/**
 * What a snippet's variables print: the note's title, and the date and time on the reader's clock.
 * `$CLIPBOARD` prints nothing yet. The page cannot read the clipboard outside a paste, so M18.3
 * asks native for it when it puts user-written templates in reach.
 */
export function snippetValues(title: string, now: Date): Record<VariableName, string> {
  return {
    TITLE: title,
    DATE: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
    TIME: `${two(now.getHours())}:${two(now.getMinutes())}`,
    CLIPBOARD: "",
  };
}
