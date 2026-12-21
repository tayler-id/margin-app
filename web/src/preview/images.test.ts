import { expect, test } from "vitest";
import { noteFileURL } from "./images";

test("a relative image path becomes a margin-file URL from the note's folder, and anything else stays", () => {
  expect(noteFileURL("Journal/Day.md", "../attachments/a%20b.png")).toBe("margin-file:///attachments/a%20b.png");
  expect(noteFileURL("Journal/Day.md", "pic.png")).toBe("margin-file:///Journal/pic.png");
  expect(noteFileURL("Day.md", "./img/Café shot.png")).toBe("margin-file:///img/Caf%C3%A9%20shot.png");
  expect(noteFileURL("Day.md", "img/x.png?v=2#top")).toBe("margin-file:///img/x.png");
  expect(noteFileURL("Journal/Day.md", "../../outside.png")).toBeUndefined();
  expect(noteFileURL("Day.md", "https://example.com/x.png")).toBeUndefined();
  expect(noteFileURL("Day.md", "//example.com/x.png")).toBeUndefined();
  expect(noteFileURL("Day.md", "data:image/png;base64,AAAA")).toBeUndefined();
  expect(noteFileURL("Day.md", "margin-file:///a.png")).toBeUndefined();
  expect(noteFileURL("Day.md", "#anchor")).toBeUndefined();
  expect(noteFileURL("Day.md", "")).toBeUndefined();
  expect(noteFileURL("Day.md", "/abs/path.png")).toBeUndefined();
});
