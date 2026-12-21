/** A schema from a connection, as the one ` ```sql ` block Import Schema proposes. */
export function importedBlock(ddl: string): string {
  return `\`\`\`sql\n${ddl.endsWith("\n") ? ddl : `${ddl}\n`}\`\`\``;
}
