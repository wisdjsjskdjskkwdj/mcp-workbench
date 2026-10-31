import type {
  DesiredServerConfig,
  JsonSchema,
} from "./types.js";
import type { WorkbenchRegistry } from "./registry.js";
import type { ProcessPool } from "./process_pool.js";
import type { McpAggregator } from "./aggregator.js";
import type { ClientAutoBinder } from "./client_binder.js";
import { VersionManager } from "./version_manager.js";

export interface MetaToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

/**
 * Built-in Self-Bootstrapping & Cache-Bypassing Meta-Tools.
 * Exposed with `studio__` naming (and aliased to `studio.` for direct invocation) so any Agent
 * can manage MCP servers, search cold tools, and invoke newly registered tools in the same turn.
 */
export class MetaToolsProvider {
  private readonly registry: WorkbenchRegistry;
  private readonly processPool: ProcessPool;
  private readonly aggregator: McpAggregator;
  private readonly clientBinder?: ClientAutoBinder;
  private readonly versionManager: VersionManager;

  constructor(
    registry: WorkbenchRegistry,
    processPool: ProcessPool,
    aggregator: McpAggregator,
    clientBinder?: ClientAutoBinder
  ) {
    this.registry = registry;
    this.processPool = processPool;
    this.aggregator = aggregator;
    this.clientBinder = clientBinder;
    this.versionManager = new VersionManager(process.env.MCP_WORKBENCH_ROOT ?? process.cwd());
  }

  public getMetaToolDefinitions(): MetaToolDefinition[] {
    return [
      {
        name: "studio__client__scan",
        description:
          "Scan the machine using the 5-Layer Discovery Funnel (Standard Paths, Install Pre-Provisioning, OS Runtime Process Table, PPID Trace) to locate AI Agents.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "studio__client__bind",
        description:
          "Surgically bind an AI Agent client to MCP Workbench (importing its existing scattered MCP servers, backing up original config, and injecting the unified Shim entrypoint).",
        inputSchema: {
          type: "object",
          properties: {
            client_id: { type: "string", description: "Target client ID (e.g. 'cursor', 'claude-code', 'windsurf')" },
            manual_path: { type: "string", description: "Optional manual install directory, executable path, or config file path if L1-L4 did not find it" },
          },
          required: ["client_id"],
        },
      },
      {
        name: "studio__client__unbind",
        description: "Restore a bound AI Agent client's original configuration from its backup.",
        inputSchema: {
          type: "object",
          properties: {
            client_id: { type: "string", description: "Target client ID to unbind" },
          },
          required: ["client_id"],
        },
      },
      {
        name: "studio__server__list",
        description:
          "List all configured MCP servers, comparing Desired State (workbench.json) with Actual Runtime State and tool counts.",
        inputSchema: {
          type: "object",
          properties: {},
        },
      },
      {
        name: "studio__server__add",
        description:
          "Dynamically register, start, handshake, and mount a new MCP Server into the Gateway without restarting host Agents.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", description: "Unique server identifier (e.g. 'weather')" },
            command: { type: "string", description: "Executable command (e.g. 'node', 'uvx', 'npx')" },
            args: { type: "array", description: "Command arguments array" },
            env: { type: "object", description: "Optional environment variables" },
            highFrequencyTools: {
              type: "array",
              description: "Optional list of tool names to expose at top-level; omit to expose all",
            },
          },
          required: ["id", "command", "args"],
        },
      },
      {
        name: "studio__server__remove",
        description: "Stop and remove an MCP Server from the Gateway and workbench.json.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", description: "Server ID to remove" },
          },
          required: ["id"],
        },
      },
      {
        name: "studio__server__restart",
        description: "Restart an existing MCP Server process and refresh its tool definitions.",
        inputSchema: {
          type: "object",
          properties: {
            id: { type: "string", description: "Server ID to restart" },
          },
          required: ["id"],
        },
      },
      {
        name: "studio__tool__search",
        description:
          "Search across all registered MCP tools (including cold/non-top-level tools and newly mounted servers) by keyword or server ID.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Keyword to match against tool name, server ID, or description" },
            server_id: { type: "string", description: "Optional server ID filter" },
          },
          required: ["query"],
        },
      },
      {
        name: "studio__tool__invoke",
        description:
          "Directly invoke any registered downstream tool via the Gateway with full schema & permission verification, bypassing client tool-list caching.",
        inputSchema: {
          type: "object",
          properties: {
            server_id: { type: "string", description: "Target MCP server ID (e.g. 'weather')" },
            tool_name: { type: "string", description: "Original tool name (e.g. 'get_forecast') or exposed name" },
            arguments: { type: "object", description: "Complete arguments object for the target downstream tool" },
          },
          required: ["server_id", "tool_name", "arguments"],
        },
      },
      {
        name: "studio__project__history",
        description:
          "Query local project version history, checkpoints, commits, and current workspace status.",
        inputSchema: {
          type: "object",
          properties: {
            limit: { type: "number", description: "Maximum number of historical records to return (default: 15)" },
          },
        },
      },
      {
        name: "studio__project__snapshot",
        description:
          "Create an atomic, named project checkpoint/snapshot with automatic git commit & tag for safe rollback.",
        inputSchema: {
          type: "object",
          properties: {
            name: { type: "string", description: "Snapshot identifier (e.g. 'before-major-refactor')" },
            description: { type: "string", description: "Optional notes about this checkpoint" },
          },
          required: ["name"],
        },
      },
      {
        name: "studio__project__rollback",
        description:
          "Safely roll back the project workspace to a specified commit ID, tag name, or snapshot. Automatically creates a pre-rollback backup tag.",
        inputSchema: {
          type: "object",
          properties: {
            target: { type: "string", description: "Commit ID, tag name, or snapshot name to roll back to" },
            safety_backup: { type: "boolean", description: "Whether to create an emergency backup before rolling back (default: true)" },
          },
          required: ["target"],
        },
      },
    ];
  }

  public isMetaTool(name: string): boolean {
    const canonical = name.replace(/\./g, "__");
    return this.getMetaToolDefinitions().some((d) => d.name === canonical);
  }

  public async executeMetaTool(
    rawName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const name = rawName.replace(/^studio__/, "studio.").replace(/__/g, ".");

    switch (name) {
      case "studio.client.scan": {
        if (!this.clientBinder) {
          throw new Error("ClientAutoBinder is not attached.");
        }
        const statuses = this.clientBinder.scanClients();
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ clients: statuses }, null, 2),
            },
          ],
        };
      }

      case "studio.client.bind": {
        if (!this.clientBinder) {
          throw new Error("ClientAutoBinder is not attached.");
        }
        const clientId = String(args.client_id ?? "").trim();
        const manualPath = args.manual_path ? String(args.manual_path) : undefined;
        const bound = await this.clientBinder.bindClient(clientId, manualPath, {
          force: Boolean(args.force),
          mode: args.mode ? String(args.mode) : "exclusive",
          autoStartImported: args.auto_start_imported !== undefined ? Boolean(args.auto_start_imported) : true,
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(bound, null, 2),
            },
          ],
        };
      }

      case "studio.client.unbind": {
        if (!this.clientBinder) {
          throw new Error("ClientAutoBinder is not attached.");
        }
        const clientId = String(args.client_id ?? "").trim();
        const restored = this.clientBinder.unbindClient(clientId);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ clientId, restored }),
            },
          ],
        };
      }

      case "studio.server.list": {
        const desiredList = this.registry.getDesiredServers();
        const allTools = this.registry.getAllTools();
        const summary = desiredList.map((desired) => {
          const actual = this.registry.getRuntimeState(desired.id);
          const serverTools = allTools.filter((t) => t.serverId === desired.id);
          return {
            serverId: desired.id,
            desiredEnabled: desired.enabled,
            actualPhase: actual?.phase ?? "stopped",
            pid: actual?.pid ?? null,
            toolCount: serverTools.length,
            tools: serverTools.map((t) => ({
              toolId: t.toolId,
              originalName: t.originalName,
              exposedName: t.exposedName,
              exposeTopLevel: t.exposeTopLevel,
            })),
          };
        });
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ servers: summary }, null, 2),
            },
          ],
        };
      }

      case "studio.server.add": {
        const id = String(args.id ?? "").trim();
        const command = String(args.command ?? "").trim();
        const cmdArgs = Array.isArray(args.args)
          ? args.args.map((a) => String(a))
          : [];
        if (!id || !command) {
          throw new Error("studio.server.add requires non-empty 'id' and 'command'.");
        }
        const newConfig: DesiredServerConfig = {
          id,
          command,
          args: cmdArgs,
          env: (args.env as Record<string, string>) ?? {},
          enabled: true,
          autoRestart: true,
          highFrequencyTools: Array.isArray(args.highFrequencyTools)
            ? args.highFrequencyTools.map(String)
            : undefined,
        };
        this.registry.upsertDesiredServer(newConfig);
        const discoveredTools = await this.aggregator.connectAndDiscoverServer(
          newConfig
        );
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  status: "mounted",
                  serverId: id,
                  runtimeState: this.registry.getRuntimeState(id),
                  discoveredTools: discoveredTools.map((t) => ({
                    toolId: t.toolId,
                    originalName: t.originalName,
                    exposedName: t.exposedName,
                    exposeTopLevel: t.exposeTopLevel,
                    description: t.description,
                    inputSchema: t.inputSchema,
                  })),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case "studio.server.remove": {
        const id = String(args.id ?? "").trim();
        await this.processPool.stopServerProcess(id);
        const removed = this.registry.removeDesiredServer(id);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ status: removed ? "removed" : "not_found", serverId: id }),
            },
          ],
        };
      }

      case "studio.server.restart": {
        const id = String(args.id ?? "").trim();
        const cfg = this.registry.getDesiredServer(id);
        if (!cfg) {
          throw new Error(`Server '${id}' not found in workbench.json.`);
        }
        await this.processPool.stopServerProcess(id);
        const tools = await this.aggregator.connectAndDiscoverServer(cfg);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                status: "restarted",
                serverId: id,
                toolCount: tools.length,
              }),
            },
          ],
        };
      }

      case "studio.tool.search": {
        const query = String(args.query ?? "");
        const serverFilter = args.server_id ? String(args.server_id) : undefined;
        const matches = this.registry.searchTools(query, serverFilter);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  query,
                  matchCount: matches.length,
                  tools: matches.map((t) => ({
                    toolId: t.toolId,
                    serverId: t.serverId,
                    originalName: t.originalName,
                    exposedName: t.exposedName,
                    exposeTopLevel: t.exposeTopLevel,
                    description: t.description,
                    inputSchema: t.inputSchema,
                  })),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case "studio.tool.invoke": {
        const serverId = String(args.server_id ?? "").trim();
        const toolName = String(args.tool_name ?? "").trim();
        const toolArgs =
          args.arguments && typeof args.arguments === "object"
            ? (args.arguments as Record<string, unknown>)
            : {};

        if (!serverId || !toolName) {
          throw new Error(
            "studio.tool.invoke requires 'server_id', 'tool_name', and 'arguments'."
          );
        }

        const toolRecord = this.registry.resolveTool(serverId, toolName);
        if (!toolRecord) {
          throw new Error(
            `Tool '${toolName}' not found on server '${serverId}'. Call studio.tool.search to inspect available tools.`
          );
        }

        return await this.aggregator.invokeDownstreamTool(toolRecord, toolArgs);
      }

      case "studio.project.history": {
        const limit = Number(args.limit ?? 15);
        const status = this.versionManager.getStatus();
        const history = this.versionManager.listHistory(limit);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ status, history }, null, 2),
            },
          ],
        };
      }

      case "studio.project.snapshot": {
        const name = String(args.name ?? "").trim();
        const description = String(args.description ?? "");
        if (!name) {
          throw new Error("studio.project.snapshot requires a 'name'.");
        }
        const res = this.versionManager.createSnapshot(name, description);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(res, null, 2),
            },
          ],
        };
      }

      case "studio.project.rollback": {
        const target = String(args.target ?? "").trim();
        const safetyBackup = args.safety_backup !== false;
        if (!target) {
          throw new Error("studio.project.rollback requires a 'target'.");
        }
        const res = this.versionManager.rollback(target, safetyBackup);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(res, null, 2),
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown studio meta-tool: ${rawName}`);
    }
  }
}
