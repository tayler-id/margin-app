/** A small working diagram of one kind (M24.13): Mermaid in the snippet syntax of `web/src/snippets/parse.ts`, with its names as fields. */
export interface DiagramTemplate {
  readonly name: string;
  readonly body: string;
}

const lines = (...text: string[]): string => text.join("\n");

/**
 * The four kinds the owner's list names. A name that Mermaid needs spelled the same in two places
 * is one field, so typing it once changes each. `$0` ends each inside its block, where a row
 * without one would leave the caret after the closing fence.
 */
export const diagramTemplates: readonly DiagramTemplate[] = [
  {
    name: "Flowchart",
    body: lines("flowchart TD", "    A[${1:Start}] --> B{${2:Ready?}}", "    B -->|Yes| C[${3:Ship it}]", "    B -->|No| D[${4:Fix it}]", "    D --> B$0"),
  },
  {
    name: "Sequence diagram",
    body: lines("sequenceDiagram", "    participant A as ${1:Client}", "    participant B as ${2:Server}", "    A->>B: ${3:Request}", "    B-->>A: ${4:Response}$0"),
  },
  {
    name: "State diagram",
    body: lines("stateDiagram-v2", "    [*] --> ${1:Idle}", "    $1 --> ${2:Running}: ${3:start}", "    $2 --> $1: ${4:stop}", "    $2 --> [*]$0"),
  },
  {
    name: "Entity relationship diagram",
    body: lines(
      "erDiagram",
      "    ${1:CUSTOMER} ||--o{ ${2:ORDER} : ${3:places}",
      "    $1 {",
      "        int id PK",
      "        string name",
      "    }",
      "    $2 {",
      "        int id PK",
      "        int customer_id FK",
      "    }$0",
    ),
  },
];
