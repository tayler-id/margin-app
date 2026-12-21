import type { CodeLanguage } from "../bridge/protocol";

/** The fence words Margin runs, each by the runner native starts (M35.3). */
export const runners: Readonly<Record<string, CodeLanguage>> = { python: "python", py: "python", javascript: "javascript", js: "javascript", zsh: "zsh", shell: "zsh", bash: "bash", sh: "bash", swift: "swift" };

/** Each runner's name in a sentence. */
export const titles: Readonly<Record<CodeLanguage, string>> = { python: "Python", javascript: "JavaScript", zsh: "shell", bash: "shell", swift: "Swift" };
