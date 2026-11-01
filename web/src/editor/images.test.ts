import { expect, test } from "vitest";
import { relativeLink } from "./images";

test("an image link climbs out of the note's folder and percent-encodes what a link cannot hold", () => {
  expect(relativeLink("Note.md", "attachments/2026-11-01 14.20.03.png")).toBe("attachments/2026-11-01%2014.20.03.png");
  expect(relativeLink("Journal/Café.md", "attachments/x.png")).toBe("../attachments/x.png");
  expect(relativeLink("A/B/C.md", "attachments/x.png")).toBe("../../attachments/x.png");
  expect(relativeLink("attachments/sub/n.md", "attachments/x.png")).toBe("../x.png");
  expect(relativeLink("Note.md", "attachments/(1) <50%>.png")).toBe("attachments/%281%29%20%3C50%25%3E.png");
});
