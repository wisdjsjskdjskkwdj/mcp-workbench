import type {
  DesiredServerConfig,
  JsonSchema,
  ToolRecord,
} from "./types.js";
import type { WorkbenchRegistry } from "./registry.js";
import type { ProcessPool } from "./process_pool.js";

/**
 * MCP Client Pool & Tool Aggregator.
 * Performs standard MCP initialize handshake, fetches `tools/list`, validates tool arguments
 * against JSON Schema before forwarding `tools/call`, and reconciles Desired vs Actual state.
 */
export class McpAggregator {
  private readonly registry: WorkbenchRegistry;
  private readonly processPool: ProcessPool;
  private readonly connectingLocks = new Map<string, Promise<ToolRecord[]>>();
  private reconcilePromise: Promise<void> | null = null;

  constructor(registry: WorkbenchRegistry, processPool: ProcessPool) {
    this.registry = registry;
    this.processPool = processPool;

    this.processPool.on("downstreamToolsChanged", (serverId: string) => {
      void this.refreshServerTools(serverId);
    });
  }

  /**
   * Starts a server process, runs MCP `initialize` + `notifications/initialized`,
   * and populates the aggregated tool registry.
   */
  public async connectAndDiscoverServer(
    config: DesiredServerConfig
  ): Promise<ToolRecord[]> {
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

  private async doConnectAndDiscover(
    config: DesiredServerConfig
  ): Promise<ToolRecord[]> {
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
            version: "0.0.1",
          },
        }
      )) as { protocolVersion?: string };

      this.processPool.sendNotification(
        config.id,
        "notifications/initialized",
        {}
      );

      this.registry.updateRuntimeState(config.id, {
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

  public async refreshServerTools(serverId: string): Promise<ToolRecord[]> {
    const listResp = (await this.processPool.sendRequest(
      serverId,
      "tools/list",
      {}
    )) as {
      tools?: Array<{
        name: string;
        description?: string;
        inputSchema?: JsonSchema;
      }>;
    };

    const tools = listResp?.tools ?? [];
    return this.registry.registerServerTools(serverId, tools);
  }

  /**
   * Reconciles Desired State in `workbench.json` with Actual Runtime State.
   */
  public async reconcileAll(): Promise<void> {
    if (this.reconcilePromise) {
      return await this.reconcilePromise;
    }
    this.reconcilePromise = this.doReconcileAll().finally(() => {
      this.reconcilePromise = null;
    });
    return await this.reconcilePromise;
  }

  private async doReconcileAll(): Promise<void> {
    const desired = this.registry.getDesiredServers();
    const desiredIds = new Set(desired.map((d) => d.id));

    for (const state of this.registry.getAllRuntimeStates()) {
      if (!desiredIds.has(state.serverId) && state.phase === "running") {
        await this.processPool.stopServerProcess(state.serverId);
      }
    }

    for (const serverConfig of desired) {
      const currentState = this.registry.getRuntimeState(serverConfig.id);
      if (serverConfig.enabled && currentState?.phase !== "running") {
        await this.connectAndDiscoverServer(serverConfig);
      } else if (!serverConfig.enabled && currentState?.phase === "running") {
        await this.processPool.stopServerProcess(serverConfig.id);
      }
    }
  }

  /**
   * Validates arguments against the registered tool's JSON Schema before routing to the downstream server.
   */
  public validateToolArguments(
    tool: ToolRecord,
    args: Record<string, unknown>
  ): void {
    const schema = tool.inputSchema;
    if (!schema || schema.type !== "object") return;

    const required = schema.required ?? [];
    for (const reqKey of required) {
      if (!(reqKey in args) || args[reqKey] === undefined) {
        throw new Error(
          `Schema validation failed for '${tool.exposedName}' (${tool.toolId}): missing required parameter '${reqKey}'.`
        );
      }
    }

    const props = (schema.properties ?? {}) as Record<
      string,
      { type?: string }
    >;
    for (const [key, value] of Object.entries(args)) {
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

  public async invokeDownstreamTool(
    tool: ToolRecord,
    args: Record<string, unknown>
  ): Promise<unknown> {
    if (!tool.enabled) {
      throw new Error(`Tool '${tool.exposedName}' (${tool.toolId}) is disabled.`);
    }
    const serverState = this.registry.getRuntimeState(tool.serverId);
    if (!serverState || serverState.phase !== "running") {
      throw new Error(
        `Server '${tool.serverId}' is not running (current phase: ${serverState?.phase ?? "unknown"}).`
      );
    }

    this.validateToolArguments(tool, args);

    return await this.processPool.sendRequest(tool.serverId, "tools/call", {
      name: tool.originalName,
      arguments: args,
    });
  }
}
