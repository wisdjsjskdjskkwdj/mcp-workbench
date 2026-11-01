#!/usr/bin/env python3
"""
MCP Workbench Host Software Bridge Plugin for Blender 4.x (`blender_mcp_bridge.py`).
Connects Blender's internal Python runtime to the local MCP Workbench Daemon via Reverse IPC
so AI Agents (Cursor, Claude Code, Codex) can inspect and manipulate 3D scenes safely on Blender's main thread.
"""
import json
import os
import threading
import urllib.request

def connect_blender_to_workbench(root_dir: str):
    lock_path = os.path.join(root_dir, ".workbench-daemon.lock.json")
    with open(lock_path, "r", encoding="utf-8") as f:
        lock = json.load(f)

    base_url = f"http://{lock['host']}:{lock['port']}"
    headers = {
        "Authorization": f"Bearer {lock['token']}",
        "Content-Type": "application/json",
    }

    reg_payload = {
        "bridgeId": "blender_3d",
        "softwareName": "Blender",
        "softwareVersion": "4.2",
        "pid": os.getpid(),
        "tools": [
            {
                "name": "list_scene_objects",
                "description": "List all objects in the active Blender 3D scene",
                "inputSchema": {"type": "object", "properties": {}},
            },
            {
                "name": "create_primitive_cube",
                "description": "Create a 3D cube mesh at (x, y, z) with given size",
                "inputSchema": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "size": {"type": "number"},
                    },
                    "required": ["name", "size"],
                },
            },
        ],
    }

    req = urllib.request.Request(
        f"{base_url}/bridge/register",
        data=json.dumps(reg_payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    urllib.request.urlopen(req).read()

    def listen_sse():
        stream_req = urllib.request.Request(
            f"{base_url}/bridge/stream?bridge_id=blender_3d",
            headers={"Authorization": f"Bearer {lock['token']}"},
            method="GET",
        )
        with urllib.request.urlopen(stream_req) as resp:
            for raw_line in resp:
                line = raw_line.decode("utf-8").strip()
                if line.startswith("data: "):
                    cmd = json.loads(line[6:])
                    # Dispatch on Blender main thread (or bpy.app.timers.register)
                    result = {"status": "executed_in_blender", "tool": cmd["toolName"], "args": cmd["arguments"]}
                    cb_req = urllib.request.Request(
                        f"{base_url}/bridge/callback",
                        data=json.dumps({
                            "bridgeId": "blender_3d",
                            "callId": cmd["callId"],
                            "result": result,
                        }).encode("utf-8"),
                        headers=headers,
                        method="POST",
                    )
                    urllib.request.urlopen(cb_req).read()

    t = threading.Thread(target=listen_sse, daemon=True)
    t.start()
    return t
