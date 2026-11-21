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

// M41.15: the hosted providers' file reaches only the hosts the owner allowed.
test("allows the hosted providers' file to reach api.openai.com and no other host", () => {
  assert.deepEqual(flagged("App/AI/HostedProviders.swift", 'var session = URLSession(configuration: .ephemeral)\ncase .openAI: URL(string: "https://api.openai.com/v1")\n'), []);
  assert.deepEqual(flagged("App/AI/HostedProviders.swift", 'case .other: URL(string: "https://api.example.com/v1")\n'), ["App/AI/HostedProviders.swift:1: names a host the owner has not allowed for the hosted providers"]);
  assert.equal(flagged("App/AppModel.swift", "let session = URLSession.shared\n").length, 1);
});

// M41.16: and Gemini's, which the owner allowed on 2026-11-20.
// M41.18: and a model server on this Mac, on the port the user sets.
test("allows the hosted providers' file to reach localhost", () => {
  assert.deepEqual(flagged("App/AI/HostedProviders.swift", 'URL(string: "http://localhost:\\(port)/v1")\n'), []);
});

// M41.17: and OpenRouter's.
test("allows the hosted providers' file to reach OpenRouter's host", () => {
  assert.deepEqual(flagged("App/AI/HostedProviders.swift", 'case .openRouter: URL(string: "https://openrouter.ai/api/v1")\n'), []);
});

test("allows the hosted providers' file to reach Gemini's host", () => {
  assert.deepEqual(flagged("App/AI/HostedProviders.swift", 'case .gemini: URL(string: "https://generativelanguage.googleapis.com/v1beta/openai")\n'), []);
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

// M25-P2-3.
test("a // inside a string does not hide the rest of the line", () => {
  assert.equal(flagged("App/Notes/Note.swift", 'let s = "https://a"; _ = URLSession.shared\n').length, 1);
});

test("a block comment on one line is skipped", () => {
  assert.deepEqual(flagged("App/Notes/Note.swift", "/* URLSession stays out */ let a = 1\n"), []);
});

for (const [name, line] of [
  ["NSURLSession", "let s = NSURLSession.sharedSession()"],
  ["NSURLConnection", "NSURLConnection(request: r, delegate: nil)"],
  ["NWListener", "let l = try NWListener(using: .tcp)"],
  ["NWBrowser", "let b = NWBrowser(for: d, using: .tcp)"],
  ["CFSocket", "let s = CFSocketCreate(nil, 0, 0, 0, 0, nil, nil)"],
  ["getaddrinfo", "getaddrinfo(host, nil, &hints, &result)"],
  ["a remote URL read as data", 'let d = try Data(contentsOf: URL(string: "https://x")!)'],
  ["a remote URL read as a string", 'let d = try String(contentsOf: URL(string: "http://x")!, encoding: .utf8)'],
]) {
  test(`flags ${name} in the app`, () => {
    assert.equal(flagged("App/AppModel.swift", `${line}\n`).length, 1);
  });
}

test("reading a local file as data is fine", () => {
  assert.deepEqual(flagged("App/Notes/Note.swift", "let d = try Data(contentsOf: file)\n"), []);
});

test("the Claude provider may name only Anthropic's host", () => {
  assert.deepEqual(flagged("App/AI/ClaudeProvider.swift", 'URL(string: "https://api.anthropic.com/v1/messages")\n'), []);
  assert.equal(flagged("App/AI/ClaudeProvider.swift", 'URL(string: "https://example.com/v1/messages")\n').length, 1);
});

test("the agent socket may open a Unix socket, which never leaves the Mac", () => {
  assert.deepEqual(flagged("App/Agents/AgentServer.swift", "let fd = socket(AF_UNIX, SOCK_STREAM, 0)\n"), []);
  assert.deepEqual(flagged("Helper/main.swift", "let fd = socket(AF_UNIX, SOCK_STREAM, 0)\n"), []);
});

test("the agent socket may open nothing else", () => {
  assert.equal(flagged("App/Agents/AgentServer.swift", "let fd = socket(AF_INET, SOCK_STREAM, 0)\n").length, 1);
  assert.equal(flagged("Helper/main.swift", "let session = URLSession.shared\n").length, 1);
});

test("a Unix socket anywhere else is still flagged", () => {
  assert.equal(flagged("App/AppModel.swift", "let fd = socket(AF_UNIX, SOCK_STREAM, 0)\n").length, 1);
});

