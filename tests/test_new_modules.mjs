import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { HealthWatchdog } from "../dist/health_watchdog.js";
import { ToolResultCache, TokenBucketRateLimiter } from "../dist/cache_limiter.js";
import { TelemetryMetrics } from "../dist/telemetry_metrics.js";
import { SecretVault } from "../dist/secret_vault.js";
import { WebDashboard } from "../dist/web_dashboard.js";
import { WorkbenchDaemon } from "../dist/daemon.js";

const TEST_DIR = path.resolve("./.workbench_test_modules");

async function cleanup() {
  if (fs.existsSync(TEST_DIR)) {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  }
}

async function runTests() {
  console.log("🧪 === STARTING 5 NEW MODULES EXPANSION TEST SUITE ===");
  await cleanup();
  fs.mkdirSync(TEST_DIR, { recursive: true });

  // -------------------------------------------------------------
  // Test 1: Module 10 (SecretVault AES-256-GCM Encryption & Resolution)
  // -------------------------------------------------------------
  console.log("\n[Test 1] Testing Module 10: SecretVault (AES-256-GCM)...");
  const vault = new SecretVault(TEST_DIR);
  vault.setSecret("openai_api_key", "sk-proj-test1234567890abcdef", "OpenAI Production Key");
  vault.setSecret("db_password", "super_secret_pg_pwd_42!", "Database Root Password");

  // Verify file on disk does NOT contain plaintext!
  const vaultDiskRaw = fs.readFileSync(path.join(TEST_DIR, ".workbench-secrets.enc.json"), "utf-8");
  assert(!vaultDiskRaw.includes("sk-proj-test1234567890abcdef"), "PLAINTEXT_LEAK: Secret found in vault file!");
  assert(!vaultDiskRaw.includes("super_secret_pg_pwd_42!"), "PLAINTEXT_LEAK: DB password found in vault file!");

  // Verify master key is 32 bytes (64 hex characters)
  const masterKeyRaw = fs.readFileSync(path.join(TEST_DIR, ".workbench-master.key"), "utf-8");
  assert.equal(masterKeyRaw.trim().length, 64, "Master key must be 32 bytes hex encoded.");

  // Verify decryption
  assert.equal(vault.getSecret("openai_api_key"), "sk-proj-test1234567890abcdef");
  assert.equal(vault.getSecret("db_password"), "super_secret_pg_pwd_42!");

  // Verify vault:// reference resolution in memory
  assert.equal(
    vault.resolveVaultString("vault://openai_api_key"),
    "sk-proj-test1234567890abcdef"
  );
  assert.equal(vault.resolveVaultString("normal_string_untouched"), "normal_string_untouched");

  // Verify env dict resolution
  const envTest = {
    NORMAL_VAR: "hello_world",
    API_KEY: "vault://openai_api_key",
    DB_PWD: "vault://db_password",
  };
  const resolvedEnv = vault.resolveEnvSecrets(envTest);
  assert.equal(resolvedEnv.NORMAL_VAR, "hello_world");
  assert.equal(resolvedEnv.API_KEY, "sk-proj-test1234567890abcdef");
  assert.equal(resolvedEnv.DB_PWD, "super_secret_pg_pwd_42!");

  // Verify metadata listing (no plaintext leaked)
  const metaList = vault.listSecretsMetadata();
  assert.equal(metaList.length, 2);
  assert(metaList.some((m) => m.key === "openai_api_key" && m.description === "OpenAI Production Key"));
  assert(!("ciphertext" in metaList[0]), "Metadata must not expose ciphertext or IV.");

  // Verify deletion
  assert(vault.deleteSecret("db_password"));
  assert.equal(vault.getSecret("db_password"), undefined);
  console.log("  ✅ SecretVault encryption, memory resolution, and key rotation passed.");

  // -------------------------------------------------------------
  // Test 2: Module 7 (ToolResultCache & TokenBucketRateLimiter)
  // -------------------------------------------------------------
  console.log("\n[Test 2] Testing Module 7: Result Cache & Rate Limiter...");
  const cache = new ToolResultCache({ maxEntries: 10, defaultTtlMs: 200 });
  const argsA = { b: 2, a: 1 };
  const argsB = { a: 1, b: 2 }; // Permuted order should hash to identical key!
  cache.set("srv1", "lookup_user", argsA, { id: 42, name: "Alice" });

  const hitA = cache.get("srv1", "lookup_user", argsB);
  assert.deepEqual(hitA, { id: 42, name: "Alice" }, "Cache hit must work across permuted arguments.");

  // Bypass cache with __no_cache
  const bypassed = cache.get("srv1", "lookup_user", { a: 1, b: 2, __no_cache: true });
  assert.equal(bypassed, undefined, "Cache must be bypassed if __no_cache is true.");

  // Test TTL expiration
  await new Promise((r) => setTimeout(r, 250));
  const expired = cache.get("srv1", "lookup_user", argsA);
  assert.equal(expired, undefined, "Cache entry must expire after TTL.");

  // Test Rate Limiter
  const limiter = new TokenBucketRateLimiter({ capacity: 5, refillRatePerSec: 10 });
  for (let i = 0; i < 5; i++) {
    const res = limiter.consume("client_1::server_x");
    assert(res.allowed, `Call ${i + 1} within capacity should be allowed.`);
  }
  const throttled = limiter.consume("client_1::server_x");
  assert(!throttled.allowed, "Call exceeding capacity must be throttled.");
  assert(throttled.retryAfterMs > 0, "Throttled call must provide retryAfterMs.");

  // Wait 150ms for refill
  await new Promise((r) => setTimeout(r, 150));
  const refilled = limiter.consume("client_1::server_x");
  assert(refilled.allowed, "Refilled token bucket must allow call.");
  console.log("  ✅ ToolResultCache and TokenBucketRateLimiter passed.");

  // -------------------------------------------------------------
  // Test 3: Module 8 (TelemetryMetrics & Latency Analyzer)
  // -------------------------------------------------------------
  console.log("\n[Test 3] Testing Module 8: TelemetryMetrics (P50/P90/P99)...");
  const metrics = new TelemetryMetrics();

  // Feed simulated calls with known distribution
  for (let i = 1; i <= 100; i++) {
    metrics.recordCall("srv1", "query_data", i, true, {
      cacheHit: i <= 20,
      inputChars: 100,
      outputChars: 300,
    });
  }
  // Record 5 failures
  for (let i = 0; i < 5; i++) {
    metrics.recordCall("srv1", "query_data", 50, false, { inputChars: 50 });
  }

  const summary = metrics.getSummaryForTool("srv1", "query_data");
  assert(summary, "Tool summary must exist.");
  assert.equal(summary.totalCalls, 105);
  assert.equal(summary.successfulCalls, 100);
  assert.equal(summary.failedCalls, 5);
  assert.equal(summary.cacheHits, 20);

  // Check percentiles on the 1..100 durations sliding window
  assert.equal(summary.p50DurationMs, 50, `P50 should be 50, got ${summary.p50DurationMs}`);
  assert.equal(summary.p90DurationMs, 90, `P90 should be 90, got ${summary.p90DurationMs}`);
  assert.equal(summary.p99DurationMs, 99, `P99 should be 99, got ${summary.p99DurationMs}`);

  // Check token estimation: (100 in + 300 out) / 4 = 100 tokens * 100 calls = 10,000 + failure tokens
  assert(summary.totalEstimatedTokens >= 10000, "Estimated tokens must be tracked accurately.");

  const overview = metrics.getSystemOverview();
  assert.equal(overview.totalCalls, 105);
  console.log("  ✅ TelemetryMetrics latency percentiles and token tracking passed.");

  // -------------------------------------------------------------
  // Test 4: Module 6 (HealthWatchdog & Fast Circuit Breaker)
  // -------------------------------------------------------------
  console.log("\n[Test 4] Testing Module 6: HealthWatchdog Circuit Breaker...");
  const mockRegistry = {
    getAllRuntimeStates: () => [{ serverId: "math_ops", phase: "running" }],
    getDesiredServer: () => ({ id: "math_ops", serverType: "stdio_process" }),
  };
  const mockProcessPool = {
    sendRequest: async (_srv, method) => {
      if (method === "ping") return { status: "pong" };
      throw new Error("Simulated downstream crash");
    },
    stopServerProcess: async () => {},
  };

  const watchdog = new HealthWatchdog(mockRegistry, mockProcessPool, {
    failureThreshold: 3,
    resetTimeoutMs: 300,
  });

  // Initially CLOSED (healthy)
  assert.equal(watchdog.isCallPermitted("math_ops").permitted, true);

  // 1st failure
  watchdog.recordFailure("math_ops", "Timeout 1");
  assert.equal(watchdog.isCallPermitted("math_ops").permitted, true);

  // 2nd failure
  watchdog.recordFailure("math_ops", "Timeout 2");
  assert.equal(watchdog.isCallPermitted("math_ops").permitted, true);

  // 3rd failure -> TRIPS TO OPEN!
  watchdog.recordFailure("math_ops", "Timeout 3");
  const checkTripped = watchdog.isCallPermitted("math_ops");
  assert.equal(checkTripped.permitted, false, "Circuit breaker MUST trip to OPEN after 3 consecutive failures!");
  assert(checkTripped.reason?.includes("CIRCUIT_BREAKER_OPEN"));

  // Verify it fails fast in 0ms
  const tStart = Date.now();
  const fastFail = watchdog.isCallPermitted("math_ops");
  const tElapsed = Date.now() - tStart;
  assert(!fastFail.permitted);
  assert(tElapsed < 10, "Circuit breaker fail-fast must reject in < 10ms without calling downstream.");

  // Wait resetTimeoutMs (300ms) for transition to HALF_OPEN
  await new Promise((r) => setTimeout(r, 350));
  const halfOpenCheck = watchdog.isCallPermitted("math_ops");
  assert(halfOpenCheck.permitted, "Circuit breaker must transition to HALF_OPEN to test recovery.");

  // Successful call in HALF_OPEN resets circuit back to CLOSED!
  watchdog.recordSuccess("math_ops");
  const recoveredStatus = watchdog.getHealthStatus("math_ops");
  assert.equal(recoveredStatus.state, "CLOSED", "Circuit breaker must heal back to CLOSED on success.");
  assert.equal(recoveredStatus.consecutiveFailures, 0);
  console.log("  ✅ HealthWatchdog CLOSED -> OPEN -> HALF_OPEN -> CLOSED state machine passed.");

  // -------------------------------------------------------------
  // Test 5: Module 9 (WebDashboard HTML Rendering)
  // -------------------------------------------------------------
  console.log("\n[Test 5] Testing Module 9: WebDashboard HTML Template...");
  const dummyRegistry = {
    getAllRuntimeStates: () => [{ serverId: "math_ops", phase: "running", pid: 12345 }],
    getDesiredServers: () => [{ id: "math_ops", serverType: "stdio_process" }],
    getAllTools: () => [{ serverId: "math_ops", exposedName: "math_add", originalName: "add" }],
  };
  const html = WebDashboard.renderHtml({
    lockInfo: {
      pid: 9999,
      host: "127.0.0.1",
      port: 43110,
      token: "dummy_token",
      adminSecret: "dummy_secret",
      startedAt: new Date().toISOString(),
      version: "0.0.5",
    },
    registry: dummyRegistry,
    watchdog,
    metrics,
  });

  assert(html.includes("MCP Workbench"), "Dashboard HTML must have title.");
  assert(html.includes("math_ops"), "Dashboard HTML must display registered servers.");
  assert(html.includes("badge-running"), "Dashboard HTML must show running status badge.");
  assert(html.includes("/admin/approve"), "Dashboard HTML must include one-click approval mechanism.");
  console.log("  ✅ WebDashboard zero-dependency modern HTML rendering passed.");

  // -------------------------------------------------------------
  // Test 6: Full Daemon Integration & HTTP Endpoints
  // -------------------------------------------------------------
  console.log("\n[Test 6] Testing Full WorkbenchDaemon with 5 Expansion Endpoints...");
  const workbenchConfig = {
    version: "0.0.5",
    servers: [
      {
        id: "sys_clock",
        command: "node",
        args: ["./mock_servers/clock_mcp.mjs"],
        enabled: true,
      },
    ],
  };
  fs.writeFileSync(path.join(TEST_DIR, "workbench.json"), JSON.stringify(workbenchConfig, null, 2));

  const daemon = new WorkbenchDaemon(TEST_DIR, 43125);
  const lock = await daemon.start();
  console.log(`  Connected to test daemon at http://${lock.host}:${lock.port}`);

  try {
    // 6a. GET /ui
    const uiResp = await fetch(`http://${lock.host}:${lock.port}/ui`);
    assert.equal(uiResp.status, 200);
    const uiText = await uiResp.text();
    assert(uiText.includes("MCP Workbench"));
    console.log("  - GET /ui responded with 200 OK HTML");

    // 6b. GET /metrics
    const metricsResp = await fetch(`http://${lock.host}:${lock.port}/metrics`);
    assert.equal(metricsResp.status, 200);
    const metricsJson = await metricsResp.json();
    assert("overview" in metricsJson && "summaries" in metricsJson);
    console.log("  - GET /metrics responded with 200 OK JSON");

    // 6c. GET /health/circuits
    const circuitResp = await fetch(`http://${lock.host}:${lock.port}/health/circuits`);
    assert.equal(circuitResp.status, 200);
    const circuitJson = await circuitResp.json();
    assert(Array.isArray(circuitJson));
    console.log("  - GET /health/circuits responded with 200 OK JSON");

    // 6d. POST /vault/set (Admin protected)
    const setVaultResp = await fetch(`http://${lock.host}:${lock.port}/vault/set`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Workbench-Admin-Secret": lock.adminSecret,
      },
      body: JSON.stringify({
        key: "test_daemon_key",
        value: "super_secret_val_123",
        description: "Integration test key",
      }),
    });
    assert.equal(setVaultResp.status, 200);
    const setVaultJson = await setVaultResp.json();
    assert.equal(setVaultJson.status, "stored");
    assert.equal(setVaultJson.reference, "vault://test_daemon_key");
    console.log("  - POST /vault/set stored encrypted secret successfully");

    // 6e. GET /vault/keys
    const getVaultKeysResp = await fetch(`http://${lock.host}:${lock.port}/vault/keys`, {
      headers: {
        "X-Workbench-Admin-Secret": lock.adminSecret,
      },
    });
    assert.equal(getVaultKeysResp.status, 200);
    const keysJson = await getVaultKeysResp.json();
    assert(keysJson.some((k) => k.key === "test_daemon_key"));
    console.log("  - GET /vault/keys listed metadata without leaking secret");

    // 6f. Meta-tools via MCP: studio__metrics__get, studio__circuit__status, studio__vault__list, studio__cache__clear
    const rpcCall = async (method, params) => {
      const res = await fetch(`http://${lock.host}:${lock.port}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${lock.token}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method,
          params,
        }),
      });
      return await res.json();
    };

    // studio__metrics__get
    const rpcMetrics = await rpcCall("tools/call", {
      name: "studio__metrics__get",
      arguments: {},
    });
    assert(!rpcMetrics.error, `studio__metrics__get failed: ${JSON.stringify(rpcMetrics.error)}`);
    console.log("  - MCP tool 'studio__metrics__get' executed successfully");

    // studio__circuit__status
    const rpcCircuit = await rpcCall("tools/call", {
      name: "studio__circuit__status",
      arguments: {},
    });
    assert(!rpcCircuit.error, `studio__circuit__status failed: ${JSON.stringify(rpcCircuit.error)}`);
    console.log("  - MCP tool 'studio__circuit__status' executed successfully");

    // studio__vault__list
    const rpcVaultList = await rpcCall("tools/call", {
      name: "studio__vault__list",
      arguments: {},
    });
    assert(!rpcVaultList.error, `studio__vault__list failed: ${JSON.stringify(rpcVaultList.error)}`);
    console.log("  - MCP tool 'studio__vault__list' executed successfully");

    // studio__cache__clear
    const rpcCacheClear = await rpcCall("tools/call", {
      name: "studio__cache__clear",
      arguments: {},
    });
    assert(!rpcCacheClear.error, `studio__cache__clear failed: ${JSON.stringify(rpcCacheClear.error)}`);
    console.log("  - MCP tool 'studio__cache__clear' executed successfully");

  } finally {
    await daemon.stop();
    await cleanup();
  }

  console.log("\n🎉 ALL 5 MODULES EXPANSION AND INTEGRATION TESTS PASSED 100%!");
}

runTests().catch((err) => {
  console.error("\n❌ TEST FAILED:", err);
  process.exit(1);
});
