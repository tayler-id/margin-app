import type { AIClaudeState, CommandModelRow } from "../bridge/protocol";

// M41.19: each command that names its own model, with that model's dated rates, from native.

let rows: readonly CommandModelRow[] = [];

export function setCommandModels(next: readonly CommandModelRow[]): void {
  rows = next;
}

/** The provider's state for a command: its own model and rates when it names one, else the provider's. */
export function stateFor(claude: AIClaudeState | undefined, command: string): AIClaudeState | undefined {
  const named = rows.find((row) => row.command === command);
  return claude && named ? { ...claude, model: named.model, rates: named.rates } : claude;
}
