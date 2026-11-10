import { expect, test } from "vitest";
import { unlink } from "./note-health";

test("Remove Link leaves a link's text, and an image or an embed goes", () => {
  expect(unlink("See [[Ghost]] today", "Ghost")).toBe("See Ghost today");
  expect(unlink("See [[Ghost|the ghost]] today", "Ghost")).toBe("See the ghost today");
  expect(unlink("Back to [[Plan#Old pricing]].", "Plan#Old pricing")).toBe("Back to Plan Old pricing.");
  expect(unlink("Jump to [[#Nowhere]]", "#Nowhere")).toBe("Jump to Nowhere");
  expect(unlink("A [gone note](Gone.md) here", "Gone.md")).toBe("A gone note here");
  expect(unlink('A [titled](<Some Note.md> "T") here', "Some Note.md")).toBe("A titled here");
  expect(unlink("Pic ![b](attachments/gone.png) end", "attachments/gone.png")).toBe("Pic  end");
  expect(unlink("Embed ![[photos/c.png|300]] end", "photos/c.png")).toBe("Embed  end");
  // Only the link to the target changes, the first of two the same.
  expect(unlink("[[Ghost]] and [[Plan]] and [[Ghost]]", "Ghost")).toBe("Ghost and [[Plan]] and [[Ghost]]");
  expect(unlink("No links here", "Ghost")).toBeNull();
});
