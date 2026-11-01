#!/usr/bin/env python3
"""
MCP Workbench Host Software Bridge Plugin for Autodesk Revit / pyRevit (`revit_pyrevit_bridge.py`).
Connects Revit's internal IronPython/CPython ExternalEvent loop to MCP Workbench Daemon.
"""
import json
import os
import urllib.request

def register_revit_bridge(root_dir: str):
    lock_path = os.path.join(root_dir, ".workbench-daemon.lock.json")
    with open(lock_path, "r", encoding="utf-8") as f:
        lock = json.load(f)

    base_url = f"http://{lock['host']}:{lock['port']}"
    headers = {
        "Authorization": f"Bearer {lock['token']}",
        "Content-Type": "application/json",
    }

    reg_payload = {
        "bridgeId": "revit_bim",
        "softwareName": "Autodesk Revit",
        "softwareVersion": "2026",
        "pid": os.getpid(),
        "tools": [
            {
                "name": "get_walls_by_level",
                "description": "Query BIM wall elements on a specified level",
                "inputSchema": {
                    "type": "object",
                    "properties": {"level": {"type": "string"}},
                    "required": ["level"],
                },
            }
        ],
    }

    req = urllib.request.Request(
        f"{base_url}/bridge/register",
        data=json.dumps(reg_payload).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    return json.loads(urllib.request.urlopen(req).read().decode("utf-8"))
