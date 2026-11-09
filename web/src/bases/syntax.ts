/** One piece of base syntax, and whether Margin reads it or keeps it untouched (D30). docs/bases.md is generated from this table. */
export interface SyntaxRow {
  where: "Base" | "View" | "Test" | "Note";
  syntax: string;
  margin: "reads" | "keeps";
  effect: string;
}

/** A subset of Obsidian's Bases syntax, so a base written in either app reads in both within it. */
export const baseSyntax: readonly SyntaxRow[] = [
  { where: "Base", syntax: "` ```base ` block, `.base` file", margin: "reads", effect: "YAML holding one base. A block draws its views in the note, and a file opens as a note of its own." },
  { where: "Base", syntax: "`filters`", margin: "reads", effect: "Which notes the base holds, as `and`, `or` and `not` lists of tests." },
  { where: "Base", syntax: "`properties`", margin: "reads", effect: "A `displayName` for each column." },
  { where: "Base", syntax: "`views`", margin: "reads", effect: "Each view in order, and the first opens." },
  { where: "Base", syntax: "`formulas`", margin: "keeps", effect: "Stays in the file as written, and the view shows it as Not supported." },
  { where: "Base", syntax: "`summaries`", margin: "keeps", effect: "Stays in the file as written, and the view shows it as Not supported." },
  { where: "View", syntax: "`type: table`", margin: "reads", effect: "A row for each note and a column for each property." },
  { where: "View", syntax: "`type: board`", margin: "reads", effect: "Margin's own view, cards in columns by `groupBy`. Moving a card sets that property." },
  { where: "View", syntax: "`type: cards`, `list`, `map`", margin: "keeps", effect: "Stays as written, and the view shows Not supported." },
  { where: "View", syntax: "`name`", margin: "reads", effect: "The view's tab." },
  { where: "View", syntax: "`order`", margin: "reads", effect: "The columns, left to right." },
  { where: "View", syntax: "`groupBy: { property: status }`", margin: "reads", effect: "A board's columns, one for each value. `direction` stays as written." },
  { where: "View", syntax: "`limit`", margin: "reads", effect: "At most this many notes." },
  { where: "View", syntax: "`filters`", margin: "reads", effect: "Joined to the base's own filters with `and`." },
  { where: "View", syntax: "`summaries`", margin: "keeps", effect: "Stays in the file as written, and the view shows it as Not supported." },
  { where: "Test", syntax: '`file.hasTag("work")`', margin: "reads", effect: "A note holds the tag, in its front matter or its text." },
  { where: "Test", syntax: '`file.hasTag("work", "home")`', margin: "reads", effect: "Any of the tags, whatever their case, and a tag inside one, such as `work/plan`." },
  { where: "Test", syntax: '`file.inFolder("Projects")`', margin: "reads", effect: "A note sits in that folder or one inside it." },
  { where: "Test", syntax: '`status == "draft"`, `!=`, `>`, `>=`, `<`, `<=`', margin: "reads", effect: "Compares a property. A bare name and `note.status` both name the front matter key." },
  { where: "Test", syntax: "`today()`", margin: "reads", effect: "Today's date in this Mac's time zone, to compare a date property with." },
  { where: "Test", syntax: "`file.name`, `file.folder`, `file.mtime`, `file.tags`", margin: "reads", effect: "The note's name, its folder, when it last changed, and its tags." },
  { where: "Test", syntax: '`file.tags.contains("home")`, `title.contains("plan")`', margin: "reads", effect: "A list holds the value, or a text holds it whatever its case." },
  { where: "Test", syntax: "`&&`, `||`, `!` and brackets", margin: "reads", effect: "Join tests inside one string. A missing value reads as false." },
  { where: "Test", syntax: "Other functions, such as `now()` and `link()`, and date sums", margin: "keeps", effect: "The view names the test it cannot read and shows no notes, rather than every note." },
  { where: "Note", syntax: "Front matter keys", margin: "reads", effect: "Each key is a property: text, a number, `true` or `false`, a date, or a list of those." },
  { where: "Note", syntax: "`tags: [work, home]`, `#work` in the text", margin: "reads", effect: "A note's tags, from its front matter and from its text in the Obsidian syntax." },
  { where: "Note", syntax: "`+++` TOML front matter", margin: "keeps", effect: "Its keys are no properties. Margin reads properties from YAML front matter between `---` lines." },
  { where: "Note", syntax: "Maps inside a key, and YAML anchors, aliases and `!!` tags", margin: "keeps", effect: "That key gives no property, and the note's other keys still read." },
  { where: "Note", syntax: "Front matter that does not parse, or a key given twice", margin: "keeps", effect: "The note has no properties, and its tags in the text still read." },
];
