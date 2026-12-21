import { expect, test } from "vitest";
import { tsvTable } from "./tsv";

test("cells from Numbers or Excel become a pipe table, the first row its heading", () => {
  expect(tsvTable("Item\tCost\nFlights\t$840\nHotel\t$600")).toBe("| Item | Cost |\n| --- | --- |\n| Flights | $840 |\n| Hotel | $600 |");
  // Excel ends each row with CRLF, the last one too.
  expect(tsvTable("Item\tCost\r\nFees\t$5\r\n")).toBe("| Item | Cost |\n| --- | --- |\n| Fees | $5 |");
  // Older Mac spreadsheets end each row with a bare CR.
  expect(tsvTable("Item\tCost\rFees\t$5\r")).toBe("| Item | Cost |\n| --- | --- |\n| Fees | $5 |");
});

test("a pipe in a cell is escaped, an empty cell stays a cell, and spaces round a cell go", () => {
  expect(tsvTable("Name\tNote\n a|b \t\nc\td | e")).toBe("| Name | Note |\n| --- | --- |\n| a\\|b |  |\n| c | d \\| e |");
  // A cell that holds a backslash before a pipe keeps both, and stays one cell (M15.F3).
  expect(tsvTable("a\\|b\tc\nd\te")).toBe("| a\\\\\\|b | c |\n| --- | --- |\n| d | e |");
  // A cell is written as the table commands write one (M19.3), so a backtick and a br tag stay the cell's text.
  expect(tsvTable("`x`\ta<br>b\nc\td")).toBe("| \\`x\\` | a\\<br>b |\n| --- | --- |\n| c | d |");
});

test("text that is not cells stays as it is", () => {
  expect(tsvTable("one line\twith a tab")).toBeNull();
  expect(tsvTable("no tabs\nat all")).toBeNull();
  expect(tsvTable("a\tb\nc\td\te")).toBeNull();
  // Code indented with tabs.
  expect(tsvTable("\tlet a = 1\n\tlet b = 2")).toBeNull();
  expect(tsvTable("")).toBeNull();
});
