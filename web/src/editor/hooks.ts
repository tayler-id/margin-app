import { isolateHistory } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import type { PluginAnswer } from "../plugins/host";
import { minimalChange } from "./external";
import { runMacro } from "./macros";

/**
 * M32.7: `.margin/hooks.json` names a command to run on save and one to run on open. A save hook
 * runs on the text about to be saved, so its change goes into that save. An open hook may run only
 * a command that changes no text, so opening a note never writes it. A hook that fails leaves the
 * note as it was and says why once, until the file is read again.
 */
export interface Hooks {
  save?: string;
  open?: string;
}

/** What a hook names. Steps run at once, a palette command's one or a macro's, and a plugin's command answers later. */
export type HookCommand = { steps: readonly string[] } | { plugin: { name: string; id: string } };

export interface HookHost {
  /** What the id names, or why it cannot be a hook. */
  find(id: string): HookCommand | { problem: string };
  /** Runs one step as the palette would, and says whether it did anything. */
  step(id: string, view: EditorView): boolean;
  call(name: string, id: string, text: string): Promise<PluginAnswer>;
  titleOf(id: string): string;
  say(text: string): void;
}

const file = ".margin/hooks.json";

export function parseHooks(text: string): Hooks | { problem: string } {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    return { problem: `${file} is not JSON, so no hook runs.` };
  }
  if (typeof read !== "object" || read === null || Array.isArray(read)) return { problem: `${file} must be an object such as {"save": "editor.formatDocument"}, so no hook runs.` };
  const hooks: Hooks = {};
  for (const [key, value] of Object.entries(read)) {
    if (key !== "save" && key !== "open") return { problem: `${file} names "${key}", and Margin runs hooks only on "save" and "open", so no hook runs.` };
    if (typeof value !== "string" || value === "") return { problem: `${file}'s "${key}" must name a command, so no hook runs.` };
    hooks[key] = value;
  }
  return hooks;
}

/** The hooks file as native sends it: its text, why native could not read it, or neither when the folder has none. */
export function hooksFrom(sent: { text?: string; problem?: string }): Hooks | { problem: string } {
  if (sent.problem !== undefined) return { problem: `Margin could not read ${file}, so no hook runs. ${sent.problem}` };
  return sent.text === undefined ? {} : parseHooks(sent.text);
}

type Which = "save" | "open";

export class HookRunner {
  private hooks: Hooks = {};
  private readonly said = new Set<string>();

  constructor(private readonly host: HookHost) {}

  /** Takes the hooks file as native read it again, so each problem may be said once more. */
  set(read: Hooks | { problem: string }): void {
    this.said.clear();
    if ("problem" in read) {
      this.hooks = {};
      this.tell(read.problem);
    } else {
      this.hooks = read;
    }
  }

  /**
   * Runs the save hook on the note about to be saved. Steps have run when this returns. A plugin's
   * command answers later, so its promise comes back, settled once the answer is in the note or
   * left out. With `plugins` false a plugin's command is left out, for a save that cannot wait.
   */
  beforeSave(view: EditorView, plugins: boolean): Promise<void> | undefined {
    const id = this.hooks.save;
    // A hook's steps put back the editor's state, which would end an input method's composition, so a save during one goes without the hook.
    if (id === undefined || view.compositionStarted) return undefined;
    const found = this.host.find(id);
    if ("problem" in found) return this.failed("save", found.problem);
    if ("steps" in found) {
      this.runSteps("save", view, id, found.steps);
      return undefined;
    }
    if (!plugins) return undefined;
    const { doc } = view.state;
    const text = doc.toString();
    return this.host.call(found.plugin.name, found.plugin.id, text).then(
      (reply) => {
        if ("problem" in reply) return this.failed("save", reply.problem);
        // Text typed while the plugin worked is saved on its own timer, which runs the hook again.
        if (view.state.doc !== doc) return;
        const change = minimalChange(text, reply.text);
        if (change) view.dispatch({ changes: change, userEvent: "input.hook", annotations: isolateHistory.of("full") });
      },
      (error: unknown) => this.failed("save", `${this.host.titleOf(id)} stopped on an error: ${error instanceof Error ? error.message : String(error)}`),
    );
  }

  /** Runs the open hook on the note just opened, and gives true when it would have changed the text, which went back as it opened. */
  afterOpen(view: EditorView): boolean {
    const id = this.hooks.open;
    if (id === undefined) return false;
    const found = this.host.find(id);
    if ("problem" in found) return this.failed("open", found.problem) ?? false;
    const title = this.host.titleOf(id);
    if ("plugin" in found) return this.failed("open", `${title} is a plugin's command, which only changes text, and opening a note never writes it.`) ?? false;
    const before = view.state;
    if (!this.runSteps("open", view, id, found.steps) || view.state.doc.eq(before.doc)) return false;
    view.setState(before);
    this.failed("open", `${title} changes the text, and opening a note never writes it.`);
    return true;
  }

  /** Runs the steps as one undo step, or puts the note back as it was when one does nothing or throws. */
  private runSteps(which: Which, view: EditorView, id: string, steps: readonly string[]): boolean {
    const before = view.state;
    let reason: string | undefined;
    try {
      const stopped = runMacro(view, steps, (step, target) => this.host.step(step, target));
      if (stopped !== undefined) reason = steps.length === 1 && steps[0] === id ? `${this.host.titleOf(id)} did nothing here.` : `${this.host.titleOf(id)} stopped at ${this.host.titleOf(stopped)}, which did nothing here.`;
    } catch (error) {
      reason = `${this.host.titleOf(id)} stopped on an error: ${error instanceof Error ? error.message : String(error)}`;
    }
    if (reason === undefined) return true;
    if (view.state !== before) view.setState(before);
    this.failed(which, reason);
    return false;
  }

  private failed(which: Which, reason: string): undefined {
    this.tell(`The ${which} hook left the note as it was. ${reason}`);
    return undefined;
  }

  private tell(text: string): void {
    if (this.said.has(text)) return;
    this.said.add(text);
    this.host.say(text);
  }
}
