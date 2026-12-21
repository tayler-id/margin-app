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

test("a reference-style image's definition points at attachments/, and an unquoted <img src> does too (M15.F2)", () => {
  const text = note(
    "![x][r] and ![y][] and ![Logo]",
    "",
    "<img src=pics/b.png width=3>",
    "",
    "[r]: pics/a.png",
    '[y]: <pics/y y.png> "Y"',
    "[logo]: https://example.com/l.png",
  );
  expect(markdownBundle("Trip.md", text, "all")).toEqual({
    title: "Trip",
    text: note(
      "![x][r] and ![y][] and ![Logo]",
      "",
      "<img src=attachments/b.png width=3>",
      "",
      "[r]: attachments/a.png",
      '[y]: attachments/y%20y.png "Y"',
      "[logo]: https://example.com/l.png",
    ),
    images: [
      { path: "pics/a.png", name: "a.png" },
      { path: "pics/y y.png", name: "y y.png" },
      { path: "pics/b.png", name: "b.png" },
    ],
  });
});

test("two images that share a definition, whatever its case, rewrite it once", () => {
  expect(markdownBundle("Trip.md", "![one][r] ![two][R]\n\n[r]: pics/a.png", "all")).toEqual({
    title: "Trip",
    text: "![one][r] ![two][R]\n\n[r]: attachments/a.png",
    images: [{ path: "pics/a.png", name: "a.png" }],
  });
  expect(markdownBundle("Trip.md", "![x][Map One]\n\n[map  one]: pics/m.png", "all").text).toBe("![x][Map One]\n\n[map  one]: attachments/m.png");
});
