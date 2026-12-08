import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { WorkbenchRegistry } from "../dist/registry.js";
import { ClientAutoBinder } from "../dist/client_binder.js";
import { WorkbenchDaemon } from "../dist/daemon.js";

const TEST_DIR = path.resolve("./.workbench_test_mount_cleanup");

function cleanup() {
  if (fs.existsSync(TEST_DIR)) {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  }
}

async function runTests() {
  console.log("🧪 === STARTING MOUNT LOGIC & ITEM CLEANUP REGRESSION TESTS ===");
  cleanup();
  fs.mkdirSync(TEST_DIR, { recursive: true });

  // 1. Verify Antigravity primary config candidate prefers ~/.gemini/config/mcp_config.json
  const initCfg = {
    version: "0.3.0",
    activeProfile: "default",
    profiles: { default: { exposeMode: "high_frequency", enabledServers: ["*"], disabledTools: [] } },
    servers: {},
  };
  fs.writeFileSync(path.join(TEST_DIR, "workbench.json"), JSON.stringify(initCfg, null, 2));

  const registry = new WorkbenchRegistry(path.join(TEST_DIR, "workbench.json"));
  const binder = new ClientAutoBinder(registry, TEST_DIR);

  // Add a custom client pointing at a local JSON file with existing MCP + custom settings
  const clientCfgPath = path.join(TEST_DIR, "mock_client_mcp.json");
  fs.writeFileSync(
    clientCfgPath,
    JSON.stringify(
      {
        theme: "dark",
        mcpServers: {
          legacy_srv: {
            command: process.execPath,
            args: ["-e", "setInterval(() => {}, 1000)"],
            cwd: TEST_DIR,
            env: { SAMPLE_ENV: "1" },
          },
        },
      },
      null,
      2
    )
  );

  const added = binder.addCustomClient("test_mock_ide", clientCfgPath);
  assert.equal(added.status, "detected_unbound");
  assert.deepEqual(added.importedServers, ["legacy_srv"]);

  // Bind in exclusive mode (do not autoStartImported to avoid spawning long-lived dummy process)
  const bound = await binder.bindClient(added.clientId, undefined, {
    mode: "exclusive",
    autoStartImported: false,
  });
  assert.equal(bound.status, "bound");
  assert.equal(bound.bindMode, "exclusive");

  // Verify cwd was preserved when importing legacy_srv into WorkbenchRegistry
  const importedDesired = registry.getDesiredServer("legacy_srv");
  assert(importedDesired, "legacy_srv should be imported into WorkbenchRegistry");
  assert.equal(importedDesired.cwd, TEST_DIR, "Imported server cwd must be preserved");

  // Simulate external drift (remove mcp-workbench manually from client config file)
  fs.writeFileSync(
    clientCfgPath,
    JSON.stringify({ theme: "dark", mcpServers: { keep_me: { command: "node", args: [] } } }, null, 2)
  );
  const scannedAfterDrift = binder.scanClients();
  const drifted = scannedAfterDrift.find((c) => c.clientId === added.clientId);
  assert.equal(drifted?.status, "detected_unbound", "Drift detection must mark externally unbound client as detected_unbound");

  // Bind in side_by_side mode, then delete backup file and verify unbind still removes mcp-workbench surgically
  const boundSideBySide = await binder.bindClient(added.clientId, undefined, {
    mode: "side_by_side",
    autoStartImported: false,
  });
  assert.equal(boundSideBySide.status, "bound");
  assert.equal(boundSideBySide.bindMode, "side_by_side");
  if (boundSideBySide.backupPath && fs.existsSync(boundSideBySide.backupPath)) {
    fs.unlinkSync(boundSideBySide.backupPath);
  }

  const unboundOk = binder.unbindClient(added.clientId);
  assert.equal(unboundOk, true);
  const afterUnbindJson = JSON.parse(fs.readFileSync(clientCfgPath, "utf-8"));
  assert(!("mcp-workbench" in (afterUnbindJson.mcpServers || {})), "unbindClient without backup must surgically remove mcp-workbench");
  assert("keep_me" in (afterUnbindJson.mcpServers || {}), "unbindClient must preserve other servers in side_by_side config");
  assert.equal(afterUnbindJson.theme, "dark", "unbindClient must preserve unrelated top-level settings");

  // Remove custom client
  assert.equal(binder.removeCustomClient(added.clientId), true);
  assert(!binder.scanClients().some((c) => c.clientId === added.clientId), "Removed custom client must not reappear");

  // 2. Integration test with WorkbenchDaemon for server stop/start/remove/clear_inactive + audit delete/clear + UI HTML
  const daemonCfg = {
    version: "0.3.0",
    activeProfile: "default",
    profiles: { default: { exposeMode: "high_frequency", enabledServers: ["*"], disabledTools: [] } },
    servers: {
      inactive_one: {
        id: "inactive_one",
        serverType: "stdio_process",
        command: "node",
        args: ["-e", "process.exit(0)"],
        enabled: false,
        autoRestart: false,
      },
      inactive_two: {
        id: "inactive_two",
        serverType: "stdio_process",
        command: "node",
        args: ["-e", "process.exit(0)"],
        enabled: false,
        autoRestart: false,
      },
    },
  };
  fs.writeFileSync(path.join(TEST_DIR, "workbench.json"), JSON.stringify(daemonCfg, null, 2));

  const daemon = new WorkbenchDaemon(TEST_DIR, 43129);
  const lock = await daemon.start();
  const baseUrl = `http://${lock.host}:${lock.port}`;

  try {
    // Check UI contains confirmation dialog and new removal/mount controls
    const uiRes = await fetch(`${baseUrl}/ui`);
    assert.equal(uiRes.status, 200);
    const uiHtml = await uiRes.text();
    assert(uiHtml.includes('id="confirmActionDialog"'), "WebConsole must render native <dialog>");
    assert(uiHtml.includes("btn-server-remove"), "WebConsole must include per-server remove button");
    assert(uiHtml.includes("clearInactiveServers"), "WebConsole must include clearInactiveServers action");
    assert(uiHtml.includes("btn-audit-delete"), "WebConsole must include single audit log delete button");
    assert(uiHtml.includes("clientBindModeSelect"), "WebConsole must include bind mode selector");

    // Stop persists enabled: false
    daemon.registry.setServerEnabled("inactive_one", true);
    const stopRes = await fetch(`${baseUrl}/admin/server-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workbench-Admin-Secret": lock.adminSecret },
      body: JSON.stringify({ action: "stop", id: "inactive_one" }),
    });
    assert.equal(stopRes.status, 200);
    assert.equal(daemon.registry.getDesiredServer("inactive_one")?.enabled, false, "stop must persist enabled=false");

    // Remove single server
    const remRes = await fetch(`${baseUrl}/admin/server-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workbench-Admin-Secret": lock.adminSecret },
      body: JSON.stringify({ action: "remove", id: "inactive_one" }),
    });
    assert.equal(remRes.status, 200);
    assert.equal(daemon.registry.getDesiredServer("inactive_one"), undefined);

    // Clear remaining inactive servers
    const clrRes = await fetch(`${baseUrl}/admin/server-action`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workbench-Admin-Secret": lock.adminSecret },
      body: JSON.stringify({ action: "clear_inactive" }),
    });
    const clrJson = await clrRes.json();
    assert.equal(clrRes.status, 200);
    assert(clrJson.removed.includes("inactive_two"), "clear_inactive must remove stopped servers");
    assert.equal(daemon.registry.getDesiredServers().length, 0);

    // Record 2 audit logs, delete 1, then clear remaining
    const aud1 = daemon.policyGuard.recordAudit({
      callerPpid: null,
      callerCwd: null,
      serverId: "test_srv",
      toolName: "test_tool_1",
      riskLevel: "safe",
      decision: "allowed",
      reason: "ok",
      durationMs: 1,
      argsPreview: "{}",
    });
    daemon.policyGuard.recordAudit({
      callerPpid: null,
      callerCwd: null,
      serverId: "test_srv",
      toolName: "test_tool_2",
      riskLevel: "safe",
      decision: "allowed",
      reason: "ok",
      durationMs: 2,
      argsPreview: "{}",
    });
    assert.equal(daemon.policyGuard.getAuditLogs(10).length, 2);

    const delAudRes = await fetch(`${baseUrl}/admin/audit-delete`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workbench-Admin-Secret": lock.adminSecret },
      body: JSON.stringify({ audit_id: aud1.auditId }),
    });
    const delAudJson = await delAudRes.json();
    assert.equal(delAudJson.deleted, true);
    assert.equal(daemon.policyGuard.getAuditLogs(10).length, 1);

    const clrAudRes = await fetch(`${baseUrl}/admin/audit-clear`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Workbench-Admin-Secret": lock.adminSecret },
      body: JSON.stringify({}),
    });
    const clrAudJson = await clrAudRes.json();
    assert.equal(clrAudJson.clearedCount, 1);
    assert.equal(daemon.policyGuard.getAuditLogs(10).length, 0);

    // Keep an idle HTTP keep-alive socket open and verify daemon.stop() still completes promptly
    const agent = new http.Agent({ keepAlive: true });
    await new Promise((resolve, reject) => {
      const req = http.get(`${baseUrl}/health`, { agent }, (res) => {
        res.resume();
        res.on("end", resolve);
      });
      req.on("error", reject);
    });
    const tStopStart = Date.now();
    await daemon.stop();
    const stopElapsed = Date.now() - tStopStart;
    agent.destroy();
    assert(stopElapsed < 2500, `daemon.stop() must close keep-alive sockets promptly (took ${stopElapsed}ms)`);
  } finally {
    await daemon.stop();
  }

  cleanup();
  console.log("✅ ALL MOUNT LOGIC & ITEM CLEANUP REGRESSION TESTS PASSED!");
}

runTests().catch((err) => {
  console.error("❌ TEST FAILED:", err);
  cleanup();
  process.exit(1);
});
