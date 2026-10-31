import { EventEmitter } from "node:events";



/**
 * Transport-Agnostic Gateway Core (v0.0.4).
 * Integrates ContextProfileRouter for per-workspace/per-client tool filtering
 * and forwards caller context to PolicyGuard & Flight Recorder.
 */
export class GatewayCore extends EventEmitter {




  constructor(
    registry,
    aggregator,
    metaTools,
    profileRouter) {
    super();
    this.registry = registry;
    this.aggregator = aggregator;
    this.metaTools = metaTools;
    this.profileRouter = profileRouter;

    this.registry.on("toolsChanged", () => {
      const notification = {
        jsonrpc: "2.0",
        method: "notifications/tools/list_changed",
        params: {},
      };
      this.emit("broadcastNotification", notification);
    });
  }

  async handleJsonRpcRequest(
    req,
    context = {}
  ) {
    if (req.id === undefined || req.id === null) {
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
                version: "0.0.4",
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
          const filteredRecords = this.profileRouter
            ? this.profileRouter.filterToolsForContext(
                context.callerCwd ?? undefined,
                context.callerClientName ?? undefined
              ).tools
            : this.registry.getTopLevelExposedTools();

          const dynamicTopLevel = filteredRecords.map((t) => ({
            name: t.exposedName,
            description: `[Server: ${t.serverId} | ID: ${t.toolId}] ${t.description}`,
            inputSchema: t.inputSchema,
          }));

          return {
            jsonrpc: "2.0",
            id: req.id,
            result: {
              tools: [...metaDefs, ...dynamicTopLevel],
            },
          };
        }

        case "tools/call": {
          const params = (req.params ?? {});
          const toolName = String(params.name ?? "");
          const toolArgs = params.arguments ?? {};

          if (this.metaTools.isMetaTool(toolName)) {
            const result = await this.metaTools.executeMetaTool(
              toolName,
              toolArgs,
              context.callerPpid ?? null,
              context.callerCwd ?? null,
              context.callerClientName ?? null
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
                message: `Tool '${toolName}' is not in top-level registry. Use 'studio__tool__search' and 'studio__tool__invoke' if it is a cold or newly added tool.`,
              },
            };
          }

          const callResult = await this.aggregator.invokeDownstreamTool(
            record,
            toolArgs,
            context.callerPpid ?? null,
            context.callerCwd ?? null,
            context.callerClientName ?? null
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
