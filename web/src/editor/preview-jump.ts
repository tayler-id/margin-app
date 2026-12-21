import type { Command } from "@codemirror/view";

/** What the page gives Show in Preview: the preview brought to the block the caret is in. */
export interface PreviewJumpHost {
  show(): void;
}

let host: PreviewJumpHost | undefined;

export function connectPreviewJump(to: PreviewJumpHost): void {
  host = to;
}

/**
 * Show in Preview (M24.3): the preview goes to the block the caret is in. From the editor alone
 * Margin shows the preview first. It is the way back from a double-click in the preview, which
 * goes to the source.
 */
export const showInPreview: Command = () => {
  if (!host) return false;
  host.show();
  return true;
};
