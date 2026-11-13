import { expect, test } from "vitest";
import { expandSnippet } from "../snippets/expand";
import { parseSnippet } from "../snippets/parse";
import { diagramTemplates } from "./templates";

const unfilled = { TITLE: "", DATE: "", TIME: "", CLIPBOARD: "" };

/** A template as it goes into a note, and what each Tab stop holds, in Tab's order. */
function printed(name: string): { text: string; fields: string[][] } | undefined {
  const body = diagramTemplates.find((each) => each.name === name)?.body;
  if (body === undefined) return undefined;
  const { text, stops } = expandSnippet(parseSnippet(body), unfilled);
  return { text, fields: stops.map(({ ranges }) => ranges.map(({ from, to }) => text.slice(from, to))) };
}

test("the four kinds come in the order the owner's list names them", () => {
  expect(diagramTemplates.map(({ name }) => name)).toEqual(["Flowchart", "Sequence diagram", "State diagram", "Entity relationship diagram"]);
});

test("the flowchart has a start, a decision with two ways out, and a way back", () => {
  expect(printed("Flowchart")).toEqual({
    text: ["flowchart TD", "    A[Start] --> B{Ready?}", "    B -->|Yes| C[Ship it]", "    B -->|No| D[Fix it]", "    D --> B"].join("\n"),
    fields: [["Start"], ["Ready?"], ["Ship it"], ["Fix it"], [""]],
  });
});

test("the sequence has two named participants, a message and its answer", () => {
  expect(printed("Sequence diagram")).toEqual({
    text: ["sequenceDiagram", "    participant A as Client", "    participant B as Server", "    A->>B: Request", "    B-->>A: Response"].join("\n"),
    fields: [["Client"], ["Server"], ["Request"], ["Response"], [""]],
  });
});

test("the state machine names each state once, and the name follows wherever it is used", () => {
  expect(printed("State diagram")).toEqual({
    text: ["stateDiagram-v2", "    [*] --> Idle", "    Idle --> Running: start", "    Running --> Idle: stop", "    Running --> [*]"].join("\n"),
    fields: [["Idle", "Idle", "Idle"], ["Running", "Running", "Running"], ["start"], ["stop"], [""]],
  });
});

test("the entity relationship diagram has two entities with their columns and the line between them", () => {
  expect(printed("Entity relationship diagram")).toEqual({
    text: [
      "erDiagram",
      "    CUSTOMER ||--o{ ORDER : places",
      "    CUSTOMER {",
      "        int id PK",
      "        string name",
      "    }",
      "    ORDER {",
      "        int id PK",
      "        int customer_id FK",
      "    }",
    ].join("\n"),
    fields: [["CUSTOMER", "CUSTOMER"], ["ORDER", "ORDER"], ["places"], [""]],
  });
});

test("every template ends with the caret after its last line, and none holds a tab", () => {
  expect(diagramTemplates.map(({ name }) => [name, printed(name)?.fields.at(-1), printed(name)?.text.includes("\t")])).toEqual([
    ["Flowchart", [""], false],
    ["Sequence diagram", [""], false],
    ["State diagram", [""], false],
    ["Entity relationship diagram", [""], false],
  ]);
});
