import { allFences } from "../blocks";
import type { Dialect } from "../dialects";
import type { Statement } from "../model";
import { prismaStatements } from "./prisma";
import { railsStatements } from "./rails";

/**
 * The schema statements a note's ORM blocks hold (D49): each ```prisma block, and each ```ruby block
 * that calls create_table. A Ruby block with no create_table is code, not a schema.
 */
export function ormStatements(note: string, dialect: Dialect): Statement[] {
  return allFences(note).flatMap(({ from, to, words }) => {
    const language = words[0];
    if (language === "prisma") return prismaStatements(note, from, to, dialect);
    if ((language === "ruby" || language === "rb") && /\bcreate_table\s+"/.test(note.slice(from, to))) return railsStatements(note, from, to, dialect);
    return [];
  });
}
