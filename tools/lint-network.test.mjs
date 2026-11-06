import { test } from "node:test";
import assert from "node:assert/strict";
import { lint } from "./lint-network.mjs";

const flagged = (path, text) => lint([{ path, text }]);

for (const [name, line] of [
  ["URLSession", "let session = URLSession.shared"],
  ["NWConnection", "let connection = NWConnection(host: host, port: port, using: .tcp)"],
  ["CFStream", "CFStreamCreatePairWithSocketToHost(nil, host, port, &read, &write)"],
  ["a socket call", "let fd = socket(AF_INET, SOCK_STREAM, 0)"],
]) {
  test(`flags ${name} in the app`, () => {
    assert.equal(flagged("App/AppModel.swift", `import Foundation\n${line}\n`).length, 1);
    assert.match(flagged("App/AppModel.swift", `import Foundation\n${line}\n`)[0], /^App\/AppModel\.swift:2: /);
  });
}

test("allows the Claude provider and the database drivers", () => {
  assert.deepEqual(flagged("App/AI/ClaudeProvider.swift", "let session = URLSession(configuration: .ephemeral)\n"), []);
  assert.deepEqual(flagged("App/Database/PostgresDriver.swift", "let connection = NWConnection(host: host, port: port, using: .tls)\n"), []);
});

test("does not allow a file that only sits beside the Claude provider", () => {
  assert.equal(flagged("App/AI/OnDeviceProvider.swift", "let session = URLSession.shared\n").length, 1);
});

test("reads past a comment, and past a word that only contains a banned name", () => {
  assert.deepEqual(flagged("App/Notes/Note.swift", "// URLSession stays out of here\nlet websocket = 1\nlet mySocket(x)\n"), []);
});

test("sees a call after code on the same line, and a trailing comment does not hide it", () => {
  assert.equal(flagged("App/Notes/Note.swift", "let a = 1; let s = URLSession.shared // fine\n").length, 1);
});
