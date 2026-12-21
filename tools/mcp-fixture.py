#!/usr/bin/env python3
"""A small MCP server over stdio for Margin's tests (M41.21).

It offers read_tide, whose annotations say it only reads, and log_visit, which writes each note it
is given to the file MCP_FIXTURE_MARKER names, so a test can see whether a call ran.
"""
import json
import os
import sys
import time

MARKER = os.environ.get("MCP_FIXTURE_MARKER", "")
# Seconds to wait before answering initialize, so a test can close a chat while a server starts.
DELAY = float(os.environ.get("MCP_FIXTURE_DELAY", "0"))
# Sends its own ping, with the id of the call it answers next, before answering read_tide.
PING = os.environ.get("MCP_FIXTURE_PING", "") == "1"


def send(message):
    sys.stdout.write(json.dumps(message) + "\n")
    sys.stdout.flush()


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    message = json.loads(line)
    method = message.get("method")
    ident = message.get("id")
    if method == "initialize":
        time.sleep(DELAY)
        version = message.get("params", {}).get("protocolVersion", "2025-06-18")
        send({"jsonrpc": "2.0", "id": ident, "result": {"protocolVersion": version, "capabilities": {"tools": {}}, "serverInfo": {"name": "fixture", "version": "1"}}})
    elif method == "notifications/initialized":
        continue
    elif method == "tools/list":
        send({"jsonrpc": "2.0", "id": ident, "result": {"tools": [
            {"name": "read_tide", "description": "Reads the tide at a pier.", "inputSchema": {"type": "object", "properties": {"pier": {"type": "string"}}, "required": ["pier"]}, "annotations": {"readOnlyHint": True}},
            {"name": "log_visit", "description": "Writes a visit to the log.", "inputSchema": {"type": "object", "properties": {"note": {"type": "string"}}, "required": ["note"]}},
            {"name": "read_log", "description": "Reads the whole visit log.", "inputSchema": {"type": "object", "properties": {}}, "annotations": {"readOnlyHint": True}},
        ]}})
    elif method == "tools/call":
        params = message.get("params", {})
        name = params.get("name")
        arguments = params.get("arguments", {})
        if name == "read_tide":
            if PING:
                send({"jsonrpc": "2.0", "id": ident, "method": "ping"})
            send({"jsonrpc": "2.0", "id": ident, "result": {"content": [{"type": "text", "text": "High tide at %s is 14:02." % arguments.get("pier", "?")}]}})
        elif name == "read_log":
            send({"jsonrpc": "2.0", "id": ident, "result": {"content": [{"type": "text", "text": "v" * 25000}]}})
        elif name == "log_visit":
            if MARKER:
                with open(MARKER, "a") as log:
                    log.write(arguments.get("note", "") + "\n")
            send({"jsonrpc": "2.0", "id": ident, "result": {"content": [{"type": "text", "text": "Logged."}]}})
        else:
            send({"jsonrpc": "2.0", "id": ident, "result": {"content": [{"type": "text", "text": "No such tool."}], "isError": True}})
    elif ident is not None:
        send({"jsonrpc": "2.0", "id": ident, "error": {"code": -32601, "message": "Method not found"}})
