import { allFences } from "../blocks";
import type { Dialect } from "../dialects";
import type { Statement } from "../model";
import { prismaStatements } from "./prisma";
import { djangoStatements, sqlalchemyStatements } from "./python";
import { railsStatements } from "./rails";

/**
 * The schema statements a note's ORM blocks hold (D49): each ```prisma block, each ```ruby block that
 * calls create_table, and each ```python block of Django models or SQLAlchemy classes with
 * __tablename__. Any other block is code, not a schema.
 */
export function ormStatements(note: string, dialect: Dialect): Statement[] {
  return allFences(note).flatMap(({ from, to, words }) => {
    const language = words[0];
    if (language === "prisma") return prismaStatements(note, from, to, dialect);
    if ((language === "ruby" || language === "rb") && /\bcreate_table\s+"/.test(note.slice(from, to))) return railsStatements(note, from, to, dialect);
    if (language === "python" || language === "py") {
      const text = note.slice(from, to);
      // A Python block is a schema only when it holds a model, so other code reads as no schema.
      if (/\(\s*models\.Model\s*\)/.test(text)) return djangoStatements(note, from, to, dialect);
      if (/^\s+__tablename__\s*=/m.test(text)) return sqlalchemyStatements(note, from, to, dialect);
    }
    return [];
  });
}
