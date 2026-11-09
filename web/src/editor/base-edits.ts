import { invertedEffects } from "@codemirror/commands";
import { type Extension, StateEffect } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

/** A base cell's write to another note, by the number native gave it (M28.6). */
export const noteWritten = StateEffect.define<number>();
const noteUnwritten = StateEffect.define<number>();

/**
 * Puts each base cell's write to another note into the open note's history, so ⌘Z and ⇧⌘Z take it
 * in turn with the user's typing. Undoing it asks native to swap that note's bytes back.
 */
export function noteWriteHistory(replay: (edit: number, redo: boolean) => void): Extension {
  return [
    invertedEffects.of((transaction) =>
      transaction.effects.flatMap((effect) => (effect.is(noteWritten) ? [noteUnwritten.of(effect.value)] : effect.is(noteUnwritten) ? [noteWritten.of(effect.value)] : [])),
    ),
    EditorView.updateListener.of((update) => {
      for (const transaction of update.transactions) {
        if (!transaction.isUserEvent("undo") && !transaction.isUserEvent("redo")) continue;
        for (const effect of transaction.effects) {
          if (effect.is(noteUnwritten)) replay(effect.value, false);
          else if (effect.is(noteWritten)) replay(effect.value, true);
        }
      }
    }),
  ];
}
