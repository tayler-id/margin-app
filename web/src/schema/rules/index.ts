import type { SchemaModel } from "../model";
import { duplicateName } from "./duplicates";
import { foreignKeyTypes } from "./foreign-keys";
import { longName } from "./names";
import { missingColumn, missingTable } from "./references";
import type { Finding, Rule } from "./rule";
import { newerFeature, unknownType } from "./types";

export const structuralRules: readonly Rule[] = [missingTable, missingColumn, foreignKeyTypes, duplicateName, longName, unknownType, newerFeature];

/** Every structural rule's findings, in note order. */
export function checkSchema(model: SchemaModel): readonly Finding[] {
  return structuralRules.flatMap(({ run }) => run(model)).sort((a, b) => a.span.from - b.span.from);
}
