import { expect, test } from "vitest";
import { codeBlocks, codeLine, testProgram } from "./code-run";

// M35.3: the blocks a note can run, and the line over a run's output.

test("a note's runnable blocks are its python, javascript, shell and swift fences, each by its runner's name", () => {
  const note = "```py\na\n```\n\n```JavaScript\nb\n```\n\n```sh\nc\n```\n\n```shell\nd\n```\n\n```swift\ne\n```\n\n```python test\nf\n```\n\n```ruby\ng\n```\n\n```sql\nh\n```\n";
  expect(codeBlocks(note).map(({ language, test, from, to }) => [language, test, note.slice(from, to)])).toEqual([
    ["python", false, "a\n"],
    ["javascript", false, "b\n"],
    ["bash", false, "c\n"],
    ["zsh", false, "d\n"],
    ["swift", false, "e\n"],
    ["python", true, "f\n"],
  ]);
});

test("the line over a run says its exit status and time, how it was stopped, or native's problem", () => {
  const base = { stdout: "", stderr: "", stdoutCut: false, stderrCut: false };
  expect(codeLine({ ...base, status: 0, ms: 84 })).toBe("Exit 0 · 84 ms");
  expect(codeLine({ ...base, status: 3, ms: 1250 })).toBe("Exit 3 · 1.3 s");
  expect(codeLine({ ...base, stopped: "user", ms: 2100 })).toBe("Stopped · 2.1 s");
  expect(codeLine({ ...base, stopped: "clock", ms: 10012 })).toBe("Stopped after 10 s");
  expect(codeLine({ problem: "Python needs the Command Line Tools. Run xcode-select --install in Terminal." })).toBe("Python needs the Command Line Tools. Run xcode-select --install in Terminal.");
});

// M35.4: a test block runs after the block it tests.

test("a test block's program is the nearest block of its language above it, then the tests", () => {
  const note = "```python\nx = 1\n```\n\n```js\ny = 2\n```\n\n```python\ndef f():\n    return 3\n```\n\n```python test\nold = 1\n```\n\n```python test\nassert f() == 3\n```\n";
  const blocks = codeBlocks(note);
  expect(testProgram(note, blocks[4]!)).toEqual({ text: "def f():\n    return 3\nassert f() == 3\n" });
  const lone = "```js\nconst two = 2;\n```\n\n```python test\nassert True\n```\n";
  expect(testProgram(lone, codeBlocks(lone)[1]!)).toEqual({ problem: "A Python test block runs the Python block above it, and there is none." });
});

test("a test run reads Passed when the program exits 0 and Failed otherwise", () => {
  const base = { stdout: "", stderr: "", stdoutCut: false, stderrCut: false };
  expect(codeLine({ ...base, status: 0, ms: 84 }, true)).toBe("Passed · 84 ms");
  expect(codeLine({ ...base, status: 1, ms: 1250 }, true)).toBe("Failed · Exit 1 · 1.3 s");
  expect(codeLine({ ...base, stopped: "user", ms: 2100 }, true)).toBe("Stopped · 2.1 s");
});
