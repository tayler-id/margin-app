# Agent bridge spike

Throwaway. It answers M29.1's question: can one MCP server reach the real `claude` and `codex` on this Mac through a Unix socket, from a helper that runs signed under the hardened runtime?

Build with `swiftc -O -swift-version 5 spikes/agent-bridge/main.swift -o build/agent-bridge/run`, then run `build/agent-bridge/run server <socket>`. An agent starts `build/agent-bridge/run helper <socket>`, which joins its stdin and stdout to the socket. It shows no window.

## Result

Yes. Both agents listed the tool, called it, and repeated its answer.

| Check | Reading |
| --- | --- |
| Claude Code 2.1.319 | `initialize` at 2025-11-25, `tools/list`, `tools/call`, and a `server/discover` it was fine to see refused |
| Codex 0.167.0 | `initialize` at 2025-06-18, `tools/list`, `tools/call` |
| Wire format | One JSON-RPC message a line, and answering with the client's `protocolVersion` satisfied both |
| Socket mode | `srw-------` after `chmod 0600` |
| Helper signed with Developer ID, flags `runtime` | connected and answered, no entitlement needed |
| Margin's sandbox | none, so a socket in Application Support needs nothing more |

## What the spike taught

- **A read tool needs `readOnlyHint`.** `codex exec` refused the call with "MCP tool call requires approval, but approval policy is never" until the tool said `annotations: {"readOnlyHint": true}`. With the hint it ran with no setup. A propose tool stays unmarked, so an agent's own approval applies.
- **`sun_path` holds 104 bytes.** A socket in the scratchpad failed to bind. `~/Library/Application Support/Margin/agent.sock` is 66 bytes for this user, but the server must check the length and say so.
- **The helper cannot be `Contents/MacOS/margin`.** APFS here ignores case, so that path is `Margin`, the app itself. It goes in `Contents/Helpers/margin`.
- **A newline ends a message, so a read must keep what follows it.** A chunk can hold two messages or half of one.

## Setup lines

The spike passed its server by flags, so it wrote to no agent's config. These are what the user runs.

```sh
claude mcp add margin -- /Applications/Margin.app/Contents/Helpers/margin mcp
codex mcp add margin -- /Applications/Margin.app/Contents/Helpers/margin mcp
```

```sh
claude -p "..." --mcp-config mcp.json --strict-mcp-config --allowedTools mcp__margin__search_notes
codex exec -c 'mcp_servers.margin.command="..."' -c 'mcp_servers.margin.args=["helper","..."]' "..."
```
