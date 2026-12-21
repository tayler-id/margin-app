import { expect, test } from "vitest";
import { createMarkdown } from "./profiles";

test("a task marker takes x in either case, as GFM allows", () => {
  expect(createMarkdown("github").render("- [X] done\n- [ ] open\n")).toBe(
    '<ul>\n<li><input type="checkbox" checked="" disabled="" /> done</li>\n<li><input type="checkbox" disabled="" /> open</li>\n</ul>\n',
  );
});
