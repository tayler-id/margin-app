import { expect, test } from "vitest";
import { markdownBundle } from "./markdown-bundle";

const note = (...lines: string[]) => lines.join("\n");

test("each image the note shows points at attachments/, once per file, and a second file of the same name is numbered", () => {
  const text = note(
    "# Trip",
    "![map](../attachments/map.png)",
    "![map again](../attachments/map.png)",
    "![[photos/beach day.png|300]]",
    "![other map](<../maps/Map.png>)",
    '<img src="../attachments/logo.png" width="40">',
    "![remote](https://example.com/a.png)",
    "![outside](../../secret.png)",
    "`![code](x.png)`",
    "",
    "```md",
    "![fenced](y.png)",
    "```",
  );
  expect(markdownBundle("Journal/Trip.md", text, "all")).toEqual({
    title: "Trip",
    text: note(
      "# Trip",
      "![map](attachments/map.png)",
      "![map again](attachments/map.png)",
      "![[attachments/beach day.png|300]]",
      "![other map](attachments/Map%202.png)",
      '<img src="attachments/logo.png" width="40">',
      "![remote](https://example.com/a.png)",
      "![outside](../../secret.png)",
      "`![code](x.png)`",
      "",
      "```md",
      "![fenced](y.png)",
      "```",
    ),
    images: [
      { path: "attachments/map.png", name: "map.png" },
      { path: "photos/beach day.png", name: "beach day.png" },
      { path: "maps/Map.png", name: "Map 2.png" },
      { path: "attachments/logo.png", name: "logo.png" },
    ],
  });
});

test("a note with no images keeps its text, and a name that needs it is percent-encoded in a Markdown link", () => {
  expect(markdownBundle("Plain.md", "# Plain\n\nWords only.\n", "all")).toEqual({ title: "Plain", text: "# Plain\n\nWords only.\n", images: [] });
  expect(markdownBundle("Plain.md", "![a](shots/a (1).png)", "all").text).toBe("![a](shots/a (1).png)");
  expect(markdownBundle("Plain.md", "![a](<shots/a (1).png>)", "all")).toEqual({ title: "Plain", text: "![a](attachments/a%20%281%29.png)", images: [{ path: "shots/a (1).png", name: "a (1).png" }] });
});
