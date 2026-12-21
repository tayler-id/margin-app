import type { Command } from "@codemirror/view";
import { templateOf } from "../commands/registry";

/** What New Note from Template needs from the page: the list of templates to pick from, and native to make the note. */
export interface TemplateHost {
  pick(): void;
  create(template: string): void;
}

let host: TemplateHost | undefined;

export function connectTemplates(next: TemplateHost): void {
  host = next;
}

export const newFromTemplateId = "note.newFromTemplate";

/** What a template command runs (M18.4), or undefined for any other id and for a template the page does not hold. */
export function templateCommand(id: string): Command | undefined {
  if (id === newFromTemplateId) {
    return () => {
      host?.pick();
      return true;
    };
  }
  const template = templateOf(id);
  if (template === undefined) return undefined;
  return () => {
    host?.create(template);
    return true;
  };
}
