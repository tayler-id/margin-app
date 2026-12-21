import type { Theme } from "./bridge/protocol";

/**
 * Sepia (M24.37): warm paper, its text a dark brown in light and a cream in dark. It sets Margin's
 * own color tokens and the surface the page paints behind the editor and the preview. Every fill is
 * the text color at a low alpha, so the neutral rules hold: selection by a fill, one hairline, no
 * accent. The user's highlight color stays the selection's, as in Standard.
 */
const sepia = `:root {
  --surface: rgb(246, 240, 228);
  --label: rgba(58, 45, 30, 0.92);
  --secondary-label: rgba(58, 45, 30, 0.7);
  --tertiary-label: rgba(58, 45, 30, 0.42);
  --hairline: rgba(58, 45, 30, 0.14);
  --chosen: rgba(58, 45, 30, 0.1);
  --field-surface: rgba(58, 45, 30, 0.05);
  --field-focus: rgba(58, 45, 30, 0.09);
  --code-fill: rgba(58, 45, 30, 0.06);
  --keycap-fill: rgba(58, 45, 30, 0.06);
  --note-highlight: rgba(58, 45, 30, 0.05);
  --search-term: rgba(58, 45, 30, 0.09);
  --find-current: rgba(58, 45, 30, 0.2);
  --sheet-surface: rgb(250, 245, 236);
  --toast-surface: rgba(250, 245, 236, 0.97);
}
@media (prefers-color-scheme: dark) {
  :root {
    --surface: rgb(36, 32, 27);
    --label: rgba(240, 228, 208, 0.9);
    --secondary-label: rgba(240, 228, 208, 0.66);
    --tertiary-label: rgba(240, 228, 208, 0.4);
    --hairline: rgba(240, 228, 208, 0.14);
    --chosen: rgba(240, 228, 208, 0.12);
    --field-surface: rgba(240, 228, 208, 0.06);
    --field-focus: rgba(240, 228, 208, 0.11);
    --code-fill: rgba(240, 228, 208, 0.07);
    --keycap-fill: rgba(240, 228, 208, 0.09);
    --note-highlight: rgba(240, 228, 208, 0.07);
    --search-term: rgba(240, 228, 208, 0.11);
    --find-current: rgba(240, 228, 208, 0.22);
    --sheet-surface: rgb(48, 43, 37);
    --toast-surface: rgba(48, 43, 37, 0.97);
  }
}`;

const styles: Record<Theme, string> = { standard: "", sepia };

let builtIn: Theme = "standard";
/** The CSS of the notes folder's theme Settings names (M24.371). It takes the built-in one's place while it is not empty. */
let own = "";

function render(): void {
  let style = document.getElementById("margin-theme");
  if (style === null) {
    style = document.createElement("style");
    style.id = "margin-theme";
    document.head.append(style);
  }
  style.textContent = own !== "" ? own : styles[builtIn];
}

/** Puts the theme's tokens last in the page's styles, so they win over the base ones. Standard leaves them empty. */
export function applyTheme(theme: Theme): void {
  builtIn = theme;
  render();
}

export function applyOwnTheme(css: string): void {
  own = css;
  render();
}
