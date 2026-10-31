import assert from "node:assert";
import http from "node:http";
import { spawn } from "node:child_process";
import readline from "node:readline";
import path from "node:path";
import { WorkbenchDaemon } from "./daemon.js";

/**
 * Automated 6-Step Acceptance Verification Suite for MCP Workbench Gateway Prototype v0.0.1.
 * Tests:
 * Step 1: Single-instance Daemon lock & duplicate launch rejection.
 * Step 2: Aggregating two MCP Servers (`math_ops` and `sys_clock`) and invoking both.
 * Step 3: Multi-client concurrent access (Client 1 via Streamable HTTP + Client 2 via Stdio Shim) sharing one Daemon.
 * Step 4: Dynamic mounting of 3rd MCP Server (`weather_service`) with `notifications/tools/list_changed` broadcast.
 * Step 5: Tool cache compatibility — searching & invoking cold/newly added tools via `studio.tool.search` and `studio.tool.invoke` (plus schema validation check).
 * Step 6: End-to-end Agent self-bootstrapping (`studio.server.add` -> discovery -> immediate call).
 */
async function postMcp(
  port: number,
  token: string,
  payload: Record<string, unknown>
): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    const raw = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path: "/mcp",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("error", reject);
    req.write(raw);
    req.end();
  });
}

async function runVerification() {
  const rootDir = path.resolve(process.cwd());
  const port = 43115;

  console.log("=== [Step 1] Verifying Single-Instance Daemon Lock & Startup ===");
  const daemon1 = new WorkbenchDaemon(rootDir, port);
  const lockInfo = await daemon1.start();
  assert.strictEqual(lockInfo.port, port, "Daemon port should match");

  const daemon2 = new WorkbenchDaemon(rootDir, port + 1);
  let duplicateBlocked = false;
  try {
    await daemon2.start();
  } catch (err: any) {
    if (String(err.message).includes("ALREADY_RUNNING")) {
      duplicateBlocked = true;
    }
  }
  assert.strictEqual(
    duplicateBlocked,
    true,
    "Second Daemon instance must be blocked by PID lock"
  );
  console.log("PASS: Step 1 - Single-Instance Daemon lock verified (PID=" + lockInfo.pid + ")");

  console.log("=== [Step 2] Verifying Two-Server Aggregation (math_ops + sys_clock) ===");
  const listResp = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
  });
  const toolNames: string[] = listResp.result.tools.map((t: any) => t.name);
  for (const name of toolNames) {
    assert(
      /^[a-zA-Z0-9_-]{1,64}$/.test(name),
      `Tool name "${name}" violates strict LLM regex ^[a-zA-Z0-9_-]{1,64}$`
    );
  }
  assert(toolNames.includes("math_ops__add"), "Should expose math_ops__add");
  assert(toolNames.includes("sys_clock__get_time"), "Should expose sys_clock__get_time");
  assert(
    !toolNames.includes("math_ops__fibonacci"),
    "Cold tool math_ops__fibonacci should NOT clutter top-level tools/list"
  );

  const addCall = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: {
      name: "math_ops__add",
      arguments: { a: 17, b: 25 },
    },
  });
  assert.strictEqual(addCall.result.content[0].text, "42", "17 + 25 should equal 42");

  const clockCall = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "sys_clock__get_time",
      arguments: { timezone: "UTC" },
    },
  });
  assert(
    String(clockCall.result.content[0].text).includes("CLOCK_OK[UTC]"),
    "sys_clock__get_time should return UTC timestamp"
  );
  console.log("PASS: Step 2 - Both initial MCP servers aggregated and invoked.");

  console.log("=== [Step 3] Verifying Multi-Client Shared Daemon (HTTP Client + Stdio Shim Client) ===");
  const shimChild = spawn("node", ["./dist/stdio_shim.js"], {
    cwd: rootDir,
    env: { ...process.env, MCP_WORKBENCH_ROOT: rootDir },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  const shimMessages: any[] = [];
  const shimNotifications: any[] = [];
  const rlShim = readline.createInterface({ input: shimChild.stdout });
  rlShim.on("line", (line) => {
    const msg = JSON.parse(line);
    if (msg.method === "notifications/tools/list_changed") {
      shimNotifications.push(msg);
    } else {
      shimMessages.push(msg);
    }
  });

  shimChild.stdin.write(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 101,
      method: "tools/call",
      params: {
        name: "math_ops__multiply",
        arguments: { a: 6, b: 7 },
      },
    }) + "\n"
  );

  for (let i = 0; i < 30 && !shimMessages.find((m) => m.id === 101); i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  const multResp = shimMessages.find((m) => m.id === 101);
  assert(multResp, "Stdio Shim client should receive response from shared Daemon");
  assert.strictEqual(multResp.result.content[0].text, "42", "6 * 7 should equal 42");
  console.log("PASS: Step 3 - Streamable HTTP Client (Claude Code) and Stdio Shim Client (Codex) share the same Daemon.");

  console.log("=== [Step 4 & Step 6] Verifying Agent Self-Bootstrapping (`studio.server.add`) & Dynamic Discovery ===");
  const addServerResp = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      name: "studio.server.add",
      arguments: {
        id: "weather_service",
        command: "node",
        args: ["./dist/test_servers/mock_server_c.js"],
      },
    },
  });
  const mountData = JSON.parse(addServerResp.result.content[0].text);
  assert.strictEqual(mountData.status, "mounted");
  assert.strictEqual(mountData.discoveredTools[0].exposedName, "weather_service__get_forecast");

  for (let i = 0; i < 30 && shimNotifications.length === 0; i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert(
    shimNotifications.length >= 1,
    "Stdio Shim client must receive notifications/tools/list_changed when HTTP client adds a server"
  );
  console.log("PASS: Step 4 & Step 6 - Agent dynamically added 3rd Server (`weather_service`) and cross-client list_changed notification fired.");

  console.log("=== [Step 5] Verifying Tool Cache Compatibility (`studio.tool.search` + `studio.tool.invoke` + Schema Validation) ===");
  // 5a: Search for cold tool `fibonacci` and newly added `get_forecast`
  const searchForecast = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: {
      name: "studio.tool.search",
      arguments: { query: "forecast" },
    },
  });
  const searchResult = JSON.parse(searchForecast.result.content[0].text);
  assert.strictEqual(searchResult.matchCount, 1);
  assert.strictEqual(searchResult.tools[0].originalName, "get_forecast");

  // 5b: Invoke newly mounted `weather_service.get_forecast` via `studio.tool.invoke` (bypassing client top-level tool list cache)
  const invokeForecast = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: {
      name: "studio.tool.invoke",
      arguments: {
        server_id: "weather_service",
        tool_name: "get_forecast",
        arguments: { city: "Shanghai", days: 3 },
      },
    },
  });
  assert.strictEqual(
    invokeForecast.result.content[0].text,
    "FORECAST[Shanghai,3d]: Sunny 22C"
  );

  // 5c: Invoke cold non-top-level tool `math_ops.fibonacci` via `studio.tool.invoke`
  const invokeFib = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: {
      name: "studio.tool.invoke",
      arguments: {
        server_id: "math_ops",
        tool_name: "fibonacci",
        arguments: { n: 10 },
      },
    },
  });
  assert.strictEqual(invokeFib.result.content[0].text, "55", "10th Fibonacci should be 55");

  // 5d: Verify Daemon rejects invalid schema arguments in `studio.tool.invoke`
  const badInvoke = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 8,
    method: "tools/call",
    params: {
      name: "studio.tool.invoke",
      arguments: {
        server_id: "weather_service",
        tool_name: "get_forecast",
        arguments: { city: "Shanghai", days: "invalid_number" },
      },
    },
  });
  assert(
    badInvoke.error && String(badInvoke.error.message).includes("Schema validation failed"),
    "Daemon must enforce JSON Schema validation on studio.tool.invoke"
  );
  console.log("PASS: Step 5 - Cold and newly mounted tools searched and invoked via studio.tool.invoke with strict Schema validation.");

  // Clean up dynamically mounted server via studio.server.remove
  const removeResp = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 9,
    method: "tools/call",
    params: {
      name: "studio.server.remove",
      arguments: { id: "weather_service" },
    },
  });
  assert.strictEqual(JSON.parse(removeResp.result.content[0].text).status, "removed");

  // Verify Step 3 also recorded StdioShim parent PID (L4 PPID Trace)
  assert(
    daemon1.connectedClientPids.has(process.pid),
    "Daemon must record caller PPID from StdioShim header (L4_PPID_TRACE)"
  );

  console.log("=== [Step 7] Verifying L3 Runtime Process Inspection & Surgical Non-Destructive Binding ===");
  const fsMod = await import("node:fs");
  const portableDir = path.join(rootDir, "tmp_portable_cursor");
  const customProfileDir = path.join(portableDir, "custom_data_dir");
  fsMod.mkdirSync(customProfileDir, { recursive: true });
  const fakeAgentScript = path.join(portableDir, "FakePortableCursor.js");
  fsMod.writeFileSync(
    fakeAgentScript,
    "setInterval(() => {}, 1000);\n",
    "utf-8"
  );
  // Pre-populate scattered MCP server + custom IDE settings in custom_data_dir/mcp.json
  const portableMcpJson = path.join(customProfileDir, "mcp.json");
  fsMod.writeFileSync(
    portableMcpJson,
    JSON.stringify(
      {
        editorTheme: "Solarized-Dark",
        keybindings: ["Ctrl+K"],
        mcpServers: {
          legacy_scattered_srv: {
            command: "node",
            args: ["legacy.js"],
          },
        },
      },
      null,
      2
    ),
    "utf-8"
  );

  // Register a custom adapter for our non-standard portable agent
  daemon1.clientBinder.registerCustomAdapter({
    clientId: "portable-cursor-test",
    displayName: "Portable Cursor Test Agent",
    processKeywords: ["FakePortableCursor.js"],
    defaultConfigCandidates: ["/non/existent/default/mcp.json"],
    defaultInstallDirs: ["/non/existent/install"],
    configFormat: "json_mcpServers",
    reloadBehavior: "hot_watch",
    portableConfigRelPath: "mcp.json",
  });

  // Spawn the fake portable agent with a custom --user-data-dir flag
  const fakeAgentProc = spawn(
    process.execPath,
    [fakeAgentScript, `--user-data-dir=${customProfileDir}`],
    { cwd: rootDir, stdio: "ignore", windowsHide: true }
  );

  await new Promise((r) => setTimeout(r, 200));

  const scanResp = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 10,
    method: "tools/call",
    params: { name: "studio.client.scan", arguments: {} },
  });
  const scanData = JSON.parse(scanResp.result.content[0].text);
  const detectedPortable = scanData.clients.find(
    (c: any) => c.clientId === "portable-cursor-test"
  );
  assert(detectedPortable, "Should include portable-cursor-test in scan");
  assert.strictEqual(
    detectedPortable.discoveryLayer,
    "L3_RUNTIME_PROCESS",
    "Must locate non-standard agent via L3 OS Runtime Process Table"
  );
  assert.strictEqual(
    detectedPortable.configPath,
    portableMcpJson,
    "Must extract --user-data-dir from running process CLI args"
  );

  const bindResp = await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 11,
    method: "tools/call",
    params: {
      name: "studio.client.bind",
      arguments: { client_id: "portable-cursor-test", auto_start_imported: false },
    },
  });
  const bindData = JSON.parse(bindResp.result.content[0].text);
  assert.strictEqual(bindData.status, "bound");
  assert(
    bindData.importedServers.includes("legacy_scattered_srv"),
    "Must import existing scattered MCP servers into Workbench"
  );

  const modifiedJson = JSON.parse(fsMod.readFileSync(portableMcpJson, "utf-8"));
  assert.strictEqual(
    modifiedJson.editorTheme,
    "Solarized-Dark",
    "Surgical merge must preserve non-MCP settings in client config"
  );
  assert(
    modifiedJson.mcpServers["mcp-workbench"],
    "Must inject mcp-workbench unified entrypoint"
  );

  // Restore original config and clean up
  await postMcp(port, lockInfo.token, {
    jsonrpc: "2.0",
    id: 12,
    method: "tools/call",
    params: {
      name: "studio.client.unbind",
      arguments: { client_id: "portable-cursor-test", auto_start_imported: false },
    },
  });
  daemon1.registry.removeDesiredServer("legacy_scattered_srv");
  fakeAgentProc.kill("SIGTERM");
  await new Promise((resolve) => {
    fakeAgentProc.once("exit", resolve);
    setTimeout(resolve, 500);
  });
  fsMod.rmSync(portableDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  console.log("PASS: Step 7 - L3 Runtime Process Detection, CLI Flag Extraction & Surgical Merge verified.");

  shimChild.kill("SIGTERM");
  await daemon1.stop();

  console.log("=== [Step 8] Verifying StdioShim Zero-Touch Auto-Wake Daemon after Cold Shutdown ===");
  const autoWakeShim = spawn("node", ["./dist/stdio_shim.js"], {
    cwd: rootDir,
    env: { ...process.env, MCP_WORKBENCH_ROOT: rootDir, MCP_WORKBENCH_PORT: String(port) },
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  const wakeMessages: any[] = [];
  const rlWake = readline.createInterface({ input: autoWakeShim.stdout });
  rlWake.on("line", (line) => {
    try {
      wakeMessages.push(JSON.parse(line));
    } catch {
      // ignore
    }
  });

  autoWakeShim.stdin.write(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 801,
      method: "tools/call",
      params: {
        name: "math_ops__add",
        arguments: { a: 100, b: 23 },
      },
    }) + "\n"
  );

  for (let i = 0; i < 50 && !wakeMessages.find((m) => m.id === 801); i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  const wakeResp = wakeMessages.find((m) => m.id === 801);
  assert(wakeResp, "StdioShim must auto-wake background Daemon and return response");
  assert.strictEqual(wakeResp.result.content[0].text, "123");

  // Shut down auto-spawned background daemon cleanly
  const lockFile = path.join(rootDir, ".workbench-daemon.lock.json");
  if (fsMod.existsSync(lockFile)) {
    const spawnedLock = JSON.parse(fsMod.readFileSync(lockFile, "utf-8"));
    try {
      process.kill(spawnedLock.pid, "SIGKILL");
    } catch {
      // ignore
    }
    for (let w = 0; w < 10; w++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        process.kill(spawnedLock.pid, 0);
      } catch {
        break; // process exited
      }
    }
    try {
      if (fsMod.existsSync(lockFile)) {
        fsMod.unlinkSync(lockFile);
      }
    } catch {
      // ignore
    }
  }
  autoWakeShim.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 200));
  console.log("PASS: Step 8 - StdioShim automatically woke up background Daemon on cold start.");
  console.log("=== ALL 8 ACCEPTANCE STEPS PASSED SUCCESSFULLY ===");
}

runVerification().catch((err) => {
  console.error("ACCEPTANCE VERIFICATION FAILED:", err);
  process.exit(1);
});
