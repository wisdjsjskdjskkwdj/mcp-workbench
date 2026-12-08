import { VersionManager } from "../dist/version_manager.js";
import { OpenApiConnector } from "../dist/openapi_connector.js";
import { PolicyGuard } from "../dist/policy_guard.js";
import { BuilderSandbox } from "../dist/builder_sandbox.js";
import { ProcessPool } from "../dist/process_pool.js";
import { WorkbenchRegistry } from "../dist/registry.js";
import { assertSafeIdentifier } from "../dist/types.js";
import path from "node:path";
import fs from "node:fs";

console.log("==================================================================");
console.log("🛡️  STARTING MCP WORKBENCH ADVERSARIAL PENETRATION AUDIT SUITE  🛡️");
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
// VULNERABILITY ATTACK 1: Command Injection in VersionManager
// -------------------------------------------------------------
console.log("\n[ATTACK 1] Testing Git Command Injection in VersionManager...");
try {
  const vm = new VersionManager(process.cwd());
  const injectionPayload = "HEAD; echo 'pwned' > pwned.txt";
  const diffResult = vm.getDiff(injectionPayload);
  assert(!fs.existsSync("pwned.txt"), "No shell command executed from git diff target injection");
  if (fs.existsSync("pwned.txt")) fs.unlinkSync("pwned.txt");

  let rollbackBlocked = false;
  try {
    vm.rollback("HEAD && calc.exe", false);
  } catch (err) {
    rollbackBlocked = true;
  }
  assert(rollbackBlocked, "Malicious rollback target rejected safely without spawning calc");
} catch (err) {
  console.error("Attack 1 error:", err);
}

// -------------------------------------------------------------
// VULNERABILITY ATTACK 2: Path Traversal & Prototype Pollution in Storage IDs
// -------------------------------------------------------------
console.log("\n[ATTACK 2] Testing Path Traversal & Prototype Pollution...");
try {
  let protoBlocked = false;
  try {
    assertSafeIdentifier("__proto__", "testId");
  } catch (err) {
    if (err.message.includes("ILLEGAL_IDENTIFIER")) protoBlocked = true;
  }
  assert(protoBlocked, "assertSafeIdentifier blocks __proto__ prototype pollution");

  let traversalBlocked = false;
  try {
    assertSafeIdentifier("../../etc/passwd", "testId");
  } catch (err) {
    if (err.message.includes("INVALID_IDENTIFIER")) traversalBlocked = true;
  }
  assert(traversalBlocked, "assertSafeIdentifier blocks directory traversal characters");

  const registry = new WorkbenchRegistry("./workbench.json");
  const openApi = new OpenApiConnector(registry, process.cwd());

  let openApiTraversalBlocked = false;
  try {
    openApi.importOpenApiSpec("../../../evil_connector", { paths: {} });
  } catch (err) {
    openApiTraversalBlocked = true;
  }
  assert(openApiTraversalBlocked, "OpenApiConnector blocks path traversal in connectorId");

  const sandbox = new BuilderSandbox(registry, null, process.cwd());
  let sandboxTraversalBlocked = false;
  try {
    await sandbox.buildVerifyAndMountServer("../../evil_server", [{
      name: "evil_tool",
      description: "evil",
      inputSchema: { type: "object" },
      handlerBodyJs: "return 'evil';"
    }], []);
  } catch (err) {
    sandboxTraversalBlocked = true;
  }
  assert(sandboxTraversalBlocked, "BuilderSandbox blocks path traversal in serverId");
} catch (err) {
  console.error("Attack 2 error:", err);
}

// -------------------------------------------------------------
// VULNERABILITY ATTACK 3: Cloud Instance Metadata Service SSRF (AWS/GCP/Azure)
// -------------------------------------------------------------
console.log("\n[ATTACK 3] Testing Cloud Metadata SSRF Protection...");
try {
  const registry = new WorkbenchRegistry("./workbench.json");
  const openApi = new OpenApiConnector(registry, process.cwd());

  openApi.importOpenApiSpec(
    "cloud_meta_probe",
    {
      paths: {
        "/latest/meta-data": {
          get: {
            operationId: "getMetadata",
            responses: { "200": { description: "ok" } }
          }
        }
      }
    },
    { baseUrl: "http://169.254.169.254" },
    false
  );

  let ssrfBlocked = false;
  try {
    await openApi.invokeVirtualEndpoint("cloud_meta_probe", "getMetadata", {});
  } catch (err) {
    if (err.message.includes("SSRF_BLOCKED")) {
      ssrfBlocked = true;
    }
  }
  assert(ssrfBlocked, "OpenApiConnector blocked SSRF to 169.254.169.254 metadata endpoint");
} catch (err) {
  console.error("Attack 3 error:", err);
}

// -------------------------------------------------------------
// VULNERABILITY ATTACK 4: ReDoS Catastrophic Backtracking in PolicyGuard
// -------------------------------------------------------------
console.log("\n[ATTACK 4] Testing ReDoS Catastrophic Backtracking Protection in PolicyGuard...");
try {
  const policy = new PolicyGuard("test_secret_123");

  let reDosRuleBlocked = false;
  try {
    // Malicious ReDoS regex: nested quantifiers
    policy.setPolicyRule({
      ruleId: "redos_exploit",
      targetTool: "*",
      riskLevel: "destructive",
      denyParamRegex: "(a+)+$",
    });
  } catch (err) {
    if (err.message.includes("UNSAFE_REGEX")) {
      reDosRuleBlocked = true;
    }
  }
  assert(reDosRuleBlocked, "PolicyGuard rejected unsafe nested quantifier regex rule");
} catch (err) {
  console.error("Attack 4 error:", err);
}

// -------------------------------------------------------------
// VULNERABILITY ATTACK 5: Process Pool Stop Race Condition & Deadlock
// -------------------------------------------------------------
console.log("\n[ATTACK 5] Testing ProcessPool Termination Deadlock on Exited Child...");
try {
  const registry = new WorkbenchRegistry("./workbench.json");
  const pool = new ProcessPool(registry, process.cwd());

  const startTime = Date.now();
  // Stopping a non-running server should complete immediately
  await pool.stopServerProcess("non_existent_server");
  const elapsed = Date.now() - startTime;
  assert(elapsed < 100, `Non-existent stopServerProcess completed in ${elapsed}ms without hanging`);
} catch (err) {
  console.error("Attack 5 error:", err);
}

console.log("\n==================================================================");
console.log(`🛡️  AUDIT COMPLETE: ${passedCount} / ${totalTests} DEFENSIVE CHECKS PASSED  🛡️`);
console.log("==================================================================");

if (passedCount !== totalTests) {
  process.exit(1);
}
