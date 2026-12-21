import { expect, test } from "vitest";
import { profileOf } from "./front-matter";

test("flavor: in YAML or TOML front matter picks the profile, in any case", () => {
  expect(profileOf("---\ntitle: Plans\nflavor: GitHub\n---\nBody\n", "all")).toBe("github");
  expect(profileOf('+++\nflavor = "pandoc"\n+++\nBody\n', "all")).toBe("pandoc");
});

test("no front matter, no flavor, an unknown flavor or broken YAML falls back", () => {
  expect(profileOf("Body\n", "obsidian")).toBe("obsidian");
  expect(profileOf("---\ntitle: Plans\n---\n", "all")).toBe("all");
  expect(profileOf("---\nflavor: kramdown\n---\n", "all")).toBe("all");
  expect(profileOf("---\nflavor: [unclosed\n---\n", "all")).toBe("all");
  expect(profileOf("Body\n---\nflavor: github\n---\n", "all")).toBe("all");
});
