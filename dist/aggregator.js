
/**
 * Unified Multi-Driver Tool Aggregator (v0.0.5).
 * Orchestrates 4 Server Driver Types without conflict:
 * 1. `stdio_process`: Standard MCP child processes managed by `ProcessPool`
 * 2. `virtual_openapi`: Zero-code in-memory REST connectors managed by `OpenApiConnector` (persisted across restarts)
 * 3. `software_bridge`: Reverse IPC connections from host apps (Blender/Revit) managed by `SoftwareBridge`
 * 4. `builder_sandbox`: Agent-synthesized & self-tested MCP servers managed by `BuilderSandbox` + `ProcessPool`
 */
export class McpAggregator {






  connectingLocks = new Map();
  reconcilePromise = null;

  constructor(
    registry,
    processPool,
    openApiConnector,
    profileRouter,
    policyGuard,
    softwareBridge) {
    this.registry = registry;
    this.processPool = processPool;
    this.openApiConnector = openApiConnector;
    this.profileRouter = profileRouter;
    this.policyGuard = policyGuard;
    this.softwareBridge = softwareBridge;

    this.processPool.on("downstreamToolsChanged", (serverId) => {
      void this.refreshServerTools(serverId);
    });
  }

  async connectAndDiscoverServer(
    config) {
    const driver = config.serverType ?? "stdio_process";
    if (driver === "virtual_openapi" || config.command === "__virtual_openapi__") {
      if (this.openApiConnector) {
        return this.openApiConnector.restorePersistedConnector(config.id);
      }
      return [];
    }
    if (driver === "software_bridge" || config.command === "__software_bridge__") {
      return this.registry.getAllTools().filter((t) => t.serverId === config.id);
    }

    const inFlight = this.connectingLocks.get(config.id);
    if (inFlight) {
      return await inFlight;
    }
    const task = this.doConnectAndDiscover(config).finally(() => {
      this.connectingLocks.delete(config.id);
    });
    this.connectingLocks.set(config.id, task);
    return await task;
  }

  async doConnectAndDiscover(
    config) {
    await this.processPool.startServerProcess(config);
    try {
      const initResult = (await this.processPool.sendRequest(
        config.id,
        "initialize",
        {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: {
            name: "mcp-workbench-gateway",
            version: "0.0.5",
          },
        }
      ));

      this.processPool.sendNotification(
        config.id,
        "notifications/initialized",
        {}
      );

      this.registry.updateRuntimeState(config.id, {
        serverType: config.serverType ?? "stdio_process",
        phase: "running",
        protocolVersion: initResult?.protocolVersion ?? "2025-06-18",
      });

      return await this.refreshServerTools(config.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.registry.updateRuntimeState(config.id, {
        phase: "failed",
        lastError: msg,
      });
      await this.processPool.stopServerProcess(config.id);
      throw err;
    }
  }

  async refreshServerTools(serverId) {
    const listResp = (await this.processPool.sendRequest(
      serverId,
      "tools/list",
      {}
    ));

    const tools = listResp?.tools ?? [];
    return this.registry.registerServerTools(serverId, tools);
  }

  async reconcileAll() {
    if (this.reconcilePromise) {
      return await this.reconcilePromise;
    }
    this.reconcilePromise = this.doReconcileAll().finally(() => {
      this.reconcilePromise = null;
    });
    return await this.reconcilePromise;
  }

  async doReconcileAll() {
    const desired = this.registry.getDesiredServers();
    const desiredIds = new Set(desired.map((d) => d.id));

    // 1. Concurrently stop any removed servers
    const stopTasks = [];
    for (const state of this.registry.getAllRuntimeStates()) {
      if (!desiredIds.has(state.serverId) && state.phase === "running") {
        if (state.serverType === "stdio_process" || state.serverType === "builder_sandbox") {
          stopTasks.push(this.processPool.stopServerProcess(state.serverId));
        }
      }
    }
    await Promise.allSettled(stopTasks);

    // 2. Concurrently reconcile and start all servers with Fault-Domain Isolation
    const reconcileTasks = desired.map(async (serverConfig) => {
      const driver = serverConfig.serverType ?? "stdio_process";
      const currentState = this.registry.getRuntimeState(serverConfig.id);

      // Software bridge plugins connect inbound; Daemon never spawns them
      if (driver === "software_bridge" || serverConfig.command === "__software_bridge__") {
        return;
      }

      // Virtual OpenAPI servers restore their persisted specs from `.workbench_openapi/` on Daemon startup
      if (driver === "virtual_openapi" || serverConfig.command === "__virtual_openapi__") {
        if (serverConfig.enabled && currentState?.phase !== "running" && this.openApiConnector) {
          try {
            this.openApiConnector.restorePersistedConnector(serverConfig.id);
          } catch (err) {
            this.registry.updateRuntimeState(serverConfig.id, {
              phase: "failed",
              lastError: err instanceof Error ? err.message : String(err),
            });
          }
        }
        return;
      }

      if (serverConfig.enabled && currentState?.phase !== "running") {
        try {
          await this.connectAndDiscoverServer(serverConfig);
        } catch (err) {
          // Fault Isolation: a single broken MCP server must NEVER crash startup or block healthy servers
          this.registry.updateRuntimeState(serverConfig.id, {
            phase: "failed",
            lastError: err instanceof Error ? err.message : String(err),
          });
        }
      } else if (!serverConfig.enabled && currentState?.phase === "running") {
        try {
          await this.processPool.stopServerProcess(serverConfig.id);
        } catch {}
      }
    });

    await Promise.allSettled(reconcileTasks);
  }

  validateToolArguments(
    tool,
    args) {
    const schema = tool.inputSchema;
    if (!schema || schema.type !== "object") return;
    const safeArgs = (args && typeof args === "object") ? args : {};

    const required = schema.required ?? [];
    for (const reqKey of required) {
      if (!(reqKey in safeArgs) || safeArgs[reqKey] === undefined) {
        throw new Error(
          `Schema validation failed for '${tool.exposedName}' (${tool.toolId}): missing required parameter '${reqKey}'.`
        );
      }
    }

    const props = (schema.properties ?? {});
    for (const [key, value] of Object.entries(safeArgs)) {
      if (key === "__approval_token") continue;
      const propSchema = props[key];
      if (!propSchema || !propSchema.type) continue;
      const actualType = Array.isArray(value) ? "array" : typeof value;
      if (propSchema.type === "number" && typeof value !== "number") {
        throw new Error(
          `Schema validation failed for '${tool.exposedName}': parameter '${key}' must be of type number, got ${actualType}.`
        );
      }
      if (propSchema.type === "string" && typeof value !== "string") {
        throw new Error(
          `Schema validation failed for '${tool.exposedName}': parameter '${key}' must be of type string, got ${actualType}.`
        );
      }
      if (propSchema.type === "boolean" && typeof value !== "boolean") {
        throw new Error(
          `Schema validation failed for '${tool.exposedName}': parameter '${key}' must be of type boolean, got ${actualType}.`
        );
      }
    }
  }

  async invokeDownstreamTool(
    tool,
    args,
    callerPpid = null,
    callerCwd = null,
    callerClientName = null
  ) {
    if (!tool.enabled) {
      throw new Error(`Tool '${tool.exposedName}' (${tool.toolId}) is disabled.`);
    }

    // Step 1: Enforce ContextProfileRouter Isolation (both direct call and studio__tool__invoke)
    if (this.profileRouter) {
      const check = this.profileRouter.isServerAllowedForContext(
        tool.serverId,
        callerCwd ?? undefined,
        callerClientName ?? undefined
      );
      if (!check.allowed) {
        if (this.policyGuard) {
          this.policyGuard.recordAudit({
            callerPpid,
            callerCwd,
            serverId: tool.serverId,
            toolName: tool.exposedName,
            riskLevel: "safe",
            decision: "blocked_profile",
            reason: `Server '${tool.serverId}' is not allowed in active Profile '${check.profileId}'`,
            durationMs: 0,
            argsPreview: JSON.stringify(args).slice(0, 200),
          });
        }
        throw new Error(
          `PROFILE_FORBIDDEN[${check.profileId}]: Server '${tool.serverId}' is not permitted in active context profile '${check.profileId}'.`
        );
      }
    }

    const serverState = this.registry.getRuntimeState(tool.serverId);
    if (!serverState || serverState.phase !== "running") {
      throw new Error(
        `Server '${tool.serverId}' is not running (current phase: ${serverState?.phase ?? "unknown"}).`
      );
    }

    // Step 2: Validate JSON Schema BEFORE checking/consuming one-time approval tokens
    this.validateToolArguments(tool, args);

    // Step 3: PolicyGuard Firewall & Two-Pass Approval Check
    let riskLevel = "safe";
    let decision = "allowed";
    if (this.policyGuard) {
      const check = this.policyGuard.verifyCallPermission(
        tool.serverId,
        tool.originalName,
        tool.exposedName,
        args,
        callerPpid,
        callerCwd
      );
      riskLevel = check.riskLevel;
      decision = check.decision;
    }

    const startMs = Date.now();
    let result;

    try {
      // Step 4: Dispatch by Server Driver Type
      if (
        this.openApiConnector &&
        this.openApiConnector.isVirtualConnector(tool.serverId)
      ) {
        result = await this.openApiConnector.invokeVirtualEndpoint(
          tool.serverId,
          tool.originalName,
          args
        );
      } else if (
        this.softwareBridge &&
        this.softwareBridge.isBridgeServer(tool.serverId)
      ) {
        result = await this.softwareBridge.invokeBridgeTool(
          tool.serverId,
          tool.originalName,
          args
        );
      } else {
        result = await this.processPool.sendRequest(tool.serverId, "tools/call", {
          name: tool.originalName,
          arguments: args,
        });
      }

      // Step 5: Record execution in Flight Recorder
      if (this.policyGuard) {
        this.policyGuard.recordAudit({
          callerPpid,
          callerCwd,
          serverId: tool.serverId,
          toolName: tool.exposedName,
          riskLevel,
          decision,
          reason: "Executed successfully",
          durationMs: Date.now() - startMs,
          argsPreview: JSON.stringify(args).slice(0, 200),
        });
      }

      return result;
    } catch (err) {
      if (this.policyGuard) {
        this.policyGuard.recordAudit({
          callerPpid,
          callerCwd,
          serverId: tool.serverId,
          toolName: tool.exposedName,
          riskLevel,
          decision: "execution_error",
          reason: `Execution failed: ${err?.message ?? String(err)}`,
          durationMs: Date.now() - startMs,
          argsPreview: JSON.stringify(args).slice(0, 200),
        });
      }
      throw err;
    }
  }
}
