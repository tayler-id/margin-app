export const findingKinds = ["assumption", "undefinedTerm", "contradiction", "duplicate", "counterargument", "noAcceptance", "needsEvidence"] as const;

const sureness = ["high", "medium", "low"] as const;

export interface Finding {
  kind: (typeof findingKinds)[number];
  title: string;
  quote: string;
  explanation: string;
  sure: (typeof sureness)[number];
}

/** Where a quote sits, allowing for the note's own line breaks. */
export function locate(doc: string, quote: string): { from: number; to: number } | null {
  const words = quote.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const pattern = new RegExp(words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"));
  const match = pattern.exec(doc);
  return match ? { from: match.index, to: match.index + match[0].length } : null;
}

function isFinding(row: unknown): row is Finding {
  if (typeof row !== "object" || row === null) return false;
  const { kind, title, quote, explanation, sure } = row as Record<string, unknown>;
  return (findingKinds as readonly unknown[]).includes(kind) && (sureness as readonly unknown[]).includes(sure) && [title, quote, explanation].every((field) => typeof field === "string");
}

/** The findings a reply holds that the note backs up. Null when the reply is not the promised shape. */
export function readFindings(reply: string, doc: string): { kept: readonly Finding[]; dropped: number } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply);
  } catch {
    return null;
  }
  const rows = typeof parsed === "object" && parsed !== null ? (parsed as { findings?: unknown }).findings : undefined;
  if (!Array.isArray(rows)) return null;
  const kept = rows.filter((row): row is Finding => isFinding(row) && locate(doc, row.quote) !== null);
  return { kept, dropped: rows.length - kept.length };
}
