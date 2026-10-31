import { EventEmitter } from "node:events";
import type {
  JsonRpcRequest,
  JsonRpcResponse,
  JsonRpcNotification,
} from "./types.js";
import type { WorkbenchRegistry } from "./registry.js";
import type { McpAggregator } from "./aggregator.js";
import type { MetaToolsProvider } from "./meta_tools.js";

/**
 * Transport-Agnostic Gateway Core.
 * Shared by both Streamable HTTP Gateway and Stdio Shim so tool routing, permission checks,
 * schema validation, and `notifications/tools/list_changed` broadcasts are 100% unified.
 */
export class GatewayCore extends EventEmitter {
  private readonly registry: WorkbenchRegistry;
  private readonly aggregator: McpAggregator;
  private readonly metaTools: MetaToolsProvider;

  constructor(
    registry: WorkbenchRegistry,
    aggregator: McpAggregator,
    metaTools: MetaToolsProvider
  ) {
    super();
    this.registry = registry;
    this.aggregator = aggregator;
    this.metaTools = metaTools;

    this.registry.on("toolsChanged", () => {
      const notification: JsonRpcNotification = {
        jsonrpc: "2.0",
        method: "notifications/tools/list_changed",
        params: {},
      };
      this.emit("broadcastNotification", notification);
    });
  }

  public async handleJsonRpcRequest(
    req: JsonRpcRequest
  ): Promise<JsonRpcResponse | null> {
    if (req.id === undefined || req.id === null) {
      // Notification from client (e.g., notifications/initialized)
      return null;
    }

    try {
      switch (req.method) {
        case "initialize": {
          return {
            jsonrpc: "2.0",
            id: req.id,
            result: {
              protocolVersion: "2025-06-18",
              capabilities: {
                tools: {
                  listChanged: true,
                },
              },
              serverInfo: {
                name: "mcp-workbench-gateway",
                version: "0.0.1",
              },
            },
          };
        }

        case "ping": {
          return {
            jsonrpc: "2.0",
            id: req.id,
            result: {},
          };
        }

        case "tools/list": {
          const metaDefs = this.metaTools.getMetaToolDefinitions();
          const dynamicTopLevel = this.registry.getTopLevelExposedTools().map(
            (t) => ({
              name: t.exposedName,
              description: `[Server: ${t.serverId} | ID: ${t.toolId}] ${t.description}`,
              inputSchema: t.inputSchema,
            })
          );

          return {
            jsonrpc: "2.0",
            id: req.id,
            result: {
              tools: [...metaDefs, ...dynamicTopLevel],
            },
          };
        }

        case "tools/call": {
          const params = (req.params ?? {}) as {
            name?: string;
            arguments?: Record<string, unknown>;
          };
          const toolName = String(params.name ?? "");
          const toolArgs = params.arguments ?? {};

          if (this.metaTools.isMetaTool(toolName)) {
            const result = await this.metaTools.executeMetaTool(
              toolName,
              toolArgs
            );
            return {
              jsonrpc: "2.0",
              id: req.id,
              result,
            };
          }

          const record = this.registry.resolveToolByExposedName(toolName);
          if (!record) {
            return {
              jsonrpc: "2.0",
              id: req.id,
              error: {
                code: -32602,
                message: `Tool '${toolName}' is not in top-level registry. Use 'studio.tool.search' and 'studio.tool.invoke' if it is a cold or newly added tool.`,
              },
            };
          }

          const callResult = await this.aggregator.invokeDownstreamTool(
            record,
            toolArgs
          );
          return {
            jsonrpc: "2.0",
            id: req.id,
            result: callResult,
          };
        }

        default:
          return {
            jsonrpc: "2.0",
            id: req.id,
            error: {
              code: -32601,
              message: `Method not found: ${req.method}`,
            },
          };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        jsonrpc: "2.0",
        id: req.id,
        error: {
          code: -32000,
          message: msg,
        },
      };
    }
  }
}
