#!/usr/bin/env python3
import urllib.request
import json
import sys

# Token from opencode config
token = "sbp_oauth_c0fd1c1a0d7237885793fd515af95989bf1067d9"
url = "https://mcp.supabase.com/mcp?project_ref=cylsqbmtglvdfubbarqe"

if len(sys.argv) < 2:
    print("Usage: call_supabase_mcp.py <tool_name> [arguments_json]")
    sys.exit(1)

tool_name = sys.argv[1]
tool_args = {}
if len(sys.argv) > 2:
    try:
        tool_args = json.loads(sys.argv[2])
    except Exception as e:
        print(f"Failed to parse arguments JSON: {e}")
        sys.exit(1)

# Step 1: Initialize session
init_payload = {
    "jsonrpc": "2.0",
    "method": "initialize",
    "params": {
        "protocolVersion": "2024-11-05",
        "capabilities": {},
        "clientInfo": {
            "name": "python-mcp-client",
            "version": "1.0.0"
        }
    },
    "id": 1
}

headers = {
    "Authorization": f"Bearer {token}",
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
}

req = urllib.request.Request(
    url,
    data=json.dumps(init_payload).encode("utf-8"),
    headers=headers,
    method="POST"
)

try:
    with urllib.request.urlopen(req) as resp:
        session_id = resp.headers.get("mcp-session-id")
        resp.read()  # consume body
except Exception as e:
    print(f"Initialization failed: {e}")
    sys.exit(1)

if not session_id:
    print("Error: No mcp-session-id returned in response headers.")
    sys.exit(1)

# Step 2: Call tool
call_payload = {
    "jsonrpc": "2.0",
    "method": "tools/call",
    "params": {
        "name": tool_name,
        "arguments": tool_args
    },
    "id": 2
}

call_headers = {
    "Authorization": f"Bearer {token}",
    "Content-Type": "application/json",
    "Accept": "application/json, text/event-stream",
    "mcp-session-id": session_id,
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"
}

req_call = urllib.request.Request(
    url,
    data=json.dumps(call_payload).encode("utf-8"),
    headers=call_headers,
    method="POST"
)

try:
    with urllib.request.urlopen(req_call) as resp_call:
        res = json.loads(resp_call.read().decode("utf-8"))
        print(json.dumps(res, indent=2))
except Exception as e:
    print(f"Tool call failed: {e}")
    sys.exit(1)
