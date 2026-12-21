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

const checkStatuses = ["pass", "fail", "cannotTell"] as const;

export interface Check {
  item: string;
  status: (typeof checkStatuses)[number];
  quote: string;
  explanation: string;
}

function isCheck(row: unknown): row is Check {
  if (typeof row !== "object" || row === null) return false;
  const { item, status, quote, explanation } = row as Record<string, unknown>;
  return (checkStatuses as readonly unknown[]).includes(status) && [item, quote, explanation].every((field) => typeof field === "string");
}

/** The list under `key` in a reply, or null when the reply is not the promised shape. */
function listIn(reply: string, key: string): readonly unknown[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(reply);
  } catch {
    return null;
  }
  const rows = typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>)[key] : undefined;
  return Array.isArray(rows) ? rows : null;
}

/** Each item of a checklist as the reply marks it. A pass needs a quote that is in the note. A fail needs none, since a thing left out has no words to quote, but one it gives must be there. */
export function readChecks(reply: string, doc: string): readonly Check[] | null {
  const rows = listIn(reply, "checks");
  if (!rows) return null;
  return rows.filter(isCheck).map((check) => {
    const backed = locate(doc, check.quote) !== null;
    const unsure = check.status === "pass" ? !backed : check.status === "fail" && check.quote.trim() !== "" && !backed;
    return unsure ? { ...check, status: "cannotTell" } : check;
  });
}

/** The findings a reply holds that the note backs up. Null when the reply is not the promised shape. */
export function readFindings(reply: string, doc: string): { kept: readonly Finding[]; dropped: number } | null {
  const rows = listIn(reply, "findings");
  if (!rows) return null;
  const kept = rows.filter((row): row is Finding => isFinding(row) && locate(doc, row.quote) !== null);
  return { kept, dropped: rows.length - kept.length };
}
