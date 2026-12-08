import { BuilderSandbox } from "../dist/builder_sandbox.js";
import { OpenApiConnector } from "../dist/openapi_connector.js";
import { ContextProfileRouter } from "../dist/profile_router.js";
import { PolicyGuard } from "../dist/policy_guard.js";
import { SoftwareBridge } from "../dist/software_bridge.js";
import { ClientAutoBinder } from "../dist/client_binder.js";
import { WorkbenchRegistry } from "../dist/registry.js";
import { McpAggregator } from "../dist/aggregator.js";
import { ProcessPool } from "../dist/process_pool.js";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";

console.log("==================================================================");
console.log("🪵  STARTING MODULAR 'WOODEN BARREL' BOTTLENECK VERIFICATION  🪵");
console.log("==================================================================");

let passedCount = 0;
let totalTests = 0;

function assert(cond, name) {
  totalTests++;
  if (cond) {
    console.log(`✅ [PASS] ${name}`);
    passedCount++;
  } else {
    console.error(`❌ [FAIL] ${name}`);
    process.exitCode = 1;
  }
}

// -------------------------------------------------------------
// MODULE 0: Cold-Start Unbind Auto-Scan
// -------------------------------------------------------------
console.log("\n[MODULE 0] Testing ClientAutoBinder Cold-Start Auto-Scan on Unbind...");
try {
  const registry = new WorkbenchRegistry("./workbench.json");
  const binder = new ClientAutoBinder(registry, process.cwd());
  // Directly call unbind without calling scanClients() first on a known client
  const unbindResult = binder.unbindClient("cursor");
  // It shouldn't crash or throw, and it scanned internally
  assert(typeof unbindResult === "boolean", "unbindClient executed cleanly on cold-start via auto-scan fallback");
} catch (err) {
  console.error("Module 0 test error:", err);
}

// -------------------------------------------------------------
// MODULE 1: Complex Real-World Content-Type Negotiation in OpenAPI
// -------------------------------------------------------------
console.log("\n[MODULE 1] Testing OpenAPI Connector Media-Type & Body Schema Negotiation...");
try {
  const registry = new WorkbenchRegistry("./workbench.json");
  const openApi = new OpenApiConnector(registry, process.cwd());
  const specWithCharset = {
    openapi: "3.0.0",
    paths: {
      "/items": {
        post: {
          operationId: "createItem",
          requestBody: {
            content: {
              "application/json; charset=utf-8": {
                schema: {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    quantity: { type: "number" }
                  },
                  required: ["name"]
                }
              }
            }
          },
          responses: { "200": { description: "Item created" } }
        }
      }
    }
  };

  const tools = openApi.importOpenApiSpec("test_charset_api", specWithCharset, {}, false);
  const createItemTool = tools.find(t => t.originalName === "createItem");
  assert(Boolean(createItemTool), "OpenAPI parsed route with 'application/json; charset=utf-8'");
  assert(Boolean(createItemTool?.inputSchema?.properties?.name), "Extracted requestBody properties across charset media-type");
} catch (err) {
  console.error("Module 1 test error:", err);
}

// -------------------------------------------------------------
// MODULE 2: Windows Case & Slash Insensitivity in Profile Router
// -------------------------------------------------------------
console.log("\n[MODULE 2] Testing ContextProfileRouter Windows Path Case & Slash Normalization...");
try {
  const registry = new WorkbenchRegistry("./workbench.json");
  const router = new ContextProfileRouter(registry);

  router.upsertProfile({
    profileId: "finance_app",
    description: "Finance workspace profile",
    allowedServers: ["sys_clock"],
    matchWorkspaceSubstr: "Projects/Finance"
  });

  // Test with reverse slash and uppercase drive letter/path
  const resolved = router.resolveProfileForContext("F:\\projects\\finance\\submodule", undefined);
  assert(resolved.profileId === "finance_app", "Profile matched case-insensitively with Windows backslashes");

  const allowed = router.isServerAllowedForContext("sys_clock", "F:\\PROJECTS\\FINANCE\\app", undefined);
  assert(allowed.allowed === true, "Allowed server resolved correctly across Windows path variations");
} catch (err) {
  console.error("Module 2 test error:", err);
}

// -------------------------------------------------------------
// MODULE 3: Human-in-the-Loop Active Rejection in PolicyGuard
// -------------------------------------------------------------
console.log("\n[MODULE 3] Testing PolicyGuard Active Admin Rejection...");
try {
  const adminSecret = "sec_test_admin_999";
  const policy = new PolicyGuard(adminSecret);

  policy.setPolicyRule({
    ruleId: "protect_vault",
    targetTool: "vault_purge",
    riskLevel: "destructive",
    requireApproval: true
  });

  let token = "";
  try {
    await policy.verifyCallPermission("vault_srv", "purge", "vault_purge", { force: true });
  } catch (err) {
    const match = err.message.match(/APPROVAL_REQUIRED\[(.*?)\]/);
    if (match) token = match[1];
  }

  assert(Boolean(token), "Generated pending approval token for destructive call");

  const pendingBefore = policy.listPendingApprovals();
  assert(pendingBefore.length === 1 && pendingBefore[0].approvalToken === token, "Token is pending approval");

  // Admin actively rejects the token
  const rejected = policy.rejectPendingTokenWithAdminSecret(token, adminSecret, "Operation deemed unsafe");
  assert(rejected === true, "Admin actively rejected the pending approval token");

  const pendingAfter = policy.listPendingApprovals();
  assert(pendingAfter.length === 0, "Pending approvals cleared after active admin rejection");

  const audits = policy.getAuditLogs(1);
  assert(audits[0]?.decision === "blocked_admin_rejected", "Audit log recorded 'blocked_admin_rejected' decision");
} catch (err) {
  console.error("Module 3 test error:", err);
}

// -------------------------------------------------------------
// MODULE 4: SoftwareBridge KeepAlive Heartbeat & Stream Resilience
// -------------------------------------------------------------
console.log("\n[MODULE 4] Testing SoftwareBridge Heartbeat Keepalive Setup...");
try {
  const registry = new WorkbenchRegistry("./workbench.json");
  const bridge = new SoftwareBridge(registry);

  bridge.registerPlugin({
    bridgeId: "cad_bridge_test",
    softwareName: "Blender",
    softwareVersion: "4.2",
    pid: process.pid,
    tools: [{ name: "render_scene", description: "Render 3D scene" }]
  });

  assert(bridge.isBridgeServer("cad_bridge_test"), "Bridge registered as virtual server");

  bridge.handlePluginDisconnect("cad_bridge_test");
  assert(bridge.listActiveBridges().length === 0, "Bridge disconnected and cleaned up gracefully");
} catch (err) {
  console.error("Module 4 test error:", err);
}

// -------------------------------------------------------------
// MODULE 5: BuilderSandbox Tool Console.log Stdout Shielding
// -------------------------------------------------------------
console.log("\n[MODULE 5] Testing BuilderSandbox Console.log Stdout Shielding...");
try {
  const registry = new WorkbenchRegistry("./workbench.json");
  const pool = new ProcessPool(registry, process.cwd());
  const aggregator = new McpAggregator(registry, pool);
  const sandbox = new BuilderSandbox(registry, aggregator, process.cwd());

  const buildResult = await sandbox.buildVerifyAndMountServer(
    "noisy_logger_srv",
    [
      {
        name: "compute_and_log",
        description: "Tool that performs noisy logging while returning valid output",
        inputSchema: {
          type: "object",
          properties: { val: { type: "number" } },
          required: ["val"]
        },
        handlerBodyJs: `
          console.log("NOISY_DEBUG_LOG: computing square of " + args.val);
          console.info("NOISY_INFO_LOG: intermediate step completed");
          return String(Number(args.val) * Number(args.val));
        `
      }
    ],
    [
      {
        toolName: "compute_and_log",
        arguments: { val: 7 },
        expectedSubstring: "49"
      }
    ]
  );

  assert(buildResult.status === "built_verified_and_mounted", "BuilderSandbox successfully verified noisy logging tool in isolation");

  // Call the tool via aggregator to confirm clean JSON-RPC communication
  const toolRec = registry.resolveToolByExposedName("noisy_logger_srv__compute_and_log");
  assert(Boolean(toolRec), "Mounted tool found in registry");

  const callResult = await aggregator.invokeDownstreamTool(toolRec, { val: 9 });
  assert(callResult.content?.[0]?.text === "81", "Tool returned 81 with zero JSON-RPC stream corruption despite console.log");

  await pool.stopServerProcess("noisy_logger_srv");
  registry.removeDesiredServer("noisy_logger_srv");
} catch (err) {
  console.error("Module 5 test error:", err);
}

console.log("\n==================================================================");
console.log(`🪵  MODULAR BENCHMARK COMPLETE: ${passedCount} / ${totalTests} CHECKS PASSED  🪵`);
console.log("==================================================================");

if (passedCount !== totalTests) {
  process.exit(1);
}
