// Reads CHANGELOG.md's version headings. A heading carries the day the version was published, or
// "not published yet" for the version main builds until its release is prepared. A date there read
// as a release that had not happened, which the owner took for one on 2026-11-23.
const heading = /^## (\d+\.\d+\.\d+), (\d{4}-\d{2}-\d{2}|not published yet)$/gm;

/** Each version's heading in the order the file holds them, `published` null while it waits. */
export function sections(text) {
  return [...text.matchAll(heading)].map((m) => ({ version: m[1], published: m[2] === "not published yet" ? null : m[2] }));
}

/** What is wrong with the headings that say not published yet, one line each. */
export function waitingProblems(text, { feed, project }) {
  const problems = [];
  for (const section of sections(text)) {
    if (section.published !== null) continue;
    if (section.version !== project) problems.push(`${section.version} says not published yet, and main builds ${project}`);
    if (feed.includes(section.version)) problems.push(`${section.version} says not published yet, and the feed offers it`);
  }
  return problems;
}
