export const profileNames = ["commonmark", "github", "obsidian", "pandoc", "multimarkdown", "all"] as const;
export type ProfileName = (typeof profileNames)[number];
