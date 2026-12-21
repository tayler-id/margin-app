import type { QueryTarget, RunPlan } from "../schema/run-plan";

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const environmentWord = (target: QueryTarget): string => target.environment[0]?.toUpperCase() + target.environment.slice(1);

/**
 * D28's sheet. It answers true only when the user pressed Run. Cancel takes the focus, so Return on
 * a sheet that just opened runs nothing, and Production's Run stays off until the name is typed exactly.
 */
export function askToRun(target: QueryTarget, plan: Extract<RunPlan, { kind: "ask" }>, restore: () => void): Promise<boolean> {
  return new Promise((answer) => {
    const backdrop = element("div", "sheet-backdrop");
    const sheet = element("div", "sheet run-sheet");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-label", "Run Statement");
    const header = element("header", "");
    header.append(element("h2", "", `Run on ${target.name}`));
    const body = element("div", "run-sheet-body");
    body.append(element("p", "run-sheet-target", `${target.name}, ${environmentWord(target)}`));
    const list = element("ul", "run-sheet-operations");
    list.append(...plan.operations.map((operation) => element("li", "", operation)));
    body.append(list, element("p", "run-sheet-effects", plan.effects));
    const run = element("button", "sheet-done", "Run");
    run.type = "button";
    const cancel = element("button", "sheet-done", "Cancel");
    cancel.type = "button";
    let field: HTMLInputElement | undefined;
    if (plan.typeName) {
      const label = element("label", "run-sheet-name", `Type ${target.name} to run this`);
      field = element("input", "");
      field.type = "text";
      field.autocomplete = "off";
      field.spellcheck = false;
      label.append(field);
      body.append(label);
      run.disabled = true;
      field.addEventListener("input", () => {
        run.disabled = field?.value !== target.name;
      });
    }
    const footer = element("footer", "run-sheet-footer");
    footer.append(cancel, run);
    sheet.append(header, body, footer);
    backdrop.append(sheet);

    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    const finish = (ran: boolean): void => {
      window.removeEventListener("keydown", onKey, true);
      backdrop.remove();
      restore();
      answer(ran);
    };
    cancel.addEventListener("click", () => finish(false));
    run.addEventListener("click", () => {
      if (!run.disabled) finish(true);
    });
    window.addEventListener("keydown", onKey, true);
    document.body.append(backdrop);
    (field ?? cancel).focus();
  });
}

/**
 * D46's sheet before the first run of a note's code in a session. It answers true only when the user
 * pressed Run, and Cancel holds the focus, so Return on a sheet that just opened runs nothing.
 */
export function askToRunCode(language: string, restore: () => void): Promise<boolean> {
  return new Promise((answer) => {
    const backdrop = element("div", "sheet-backdrop");
    const sheet = element("div", "sheet run-sheet");
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    sheet.setAttribute("aria-label", "Run Code");
    const header = element("header", "");
    header.append(element("h2", "", `Run ${language} code?`));
    const body = element("div", "run-sheet-body");
    body.append(element("p", "run-sheet-effects", "It runs on this Mac. It can read your files, write only in a temporary folder that goes after the run, and reach no network."));
    const run = element("button", "sheet-done", "Run");
    run.type = "button";
    const cancel = element("button", "sheet-done", "Cancel");
    cancel.type = "button";
    const footer = element("footer", "run-sheet-footer");
    footer.append(cancel, run);
    sheet.append(header, body, footer);
    backdrop.append(sheet);
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    const finish = (ran: boolean): void => {
      window.removeEventListener("keydown", onKey, true);
      backdrop.remove();
      restore();
      answer(ran);
    };
    cancel.addEventListener("click", () => finish(false));
    run.addEventListener("click", () => finish(true));
    window.addEventListener("keydown", onKey, true);
    document.body.append(backdrop);
    cancel.focus();
  });
}
