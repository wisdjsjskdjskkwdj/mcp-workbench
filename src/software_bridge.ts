import http from "node:http";
import type { WorkbenchRegistry } from "./registry.js";
import type { JsonSchema, ToolRecord } from "./types.js";

export interface BridgePluginRegistration {
  bridgeId: string;
  softwareName: string;
  softwareVersion: string;
  pid: number;
  tools: Array<{
    name: string;
    description?: string;
    inputSchema?: JsonSchema;
  }>;
}

interface ActiveBridgeSession {
  registration: BridgePluginRegistration;
  sseRes: http.ServerResponse | null;
  heartbeatTimer?: NodeJS.Timeout | null;
  pendingCalls: Map<
    string,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      timer: NodeJS.Timeout;
    }
  >;
  nextCallSeq: number;
}

/**
 * Module 4 (v0.0.5): Host Software IPC Reverse Bridge (`SoftwareBridge`).
 * Designed for heavy desktop applications (Blender, Revit, AutoCAD, Unity, Office) whose SDKs
 * must run inside the host application's main UI/document thread:
 * 1. Host plugin connects inbound to Daemon (`/bridge/register` + `/bridge/stream?bridge_id=...`).
 * 2. Tools immediately appear in `WorkbenchRegistry` with `serverType: "software_bridge"`.
 * 3. When an Agent invokes a bridge tool, `SoftwareBridge` pushes a JSON-RPC command frame down
 *    the plugin's SSE stream and resolves when the plugin posts the main-thread result to `/bridge/callback`.
 * 4. If the host software closes (SSE stream disconnects), its tools are automatically unmarked/cleared.
 */
export class SoftwareBridge {
  private readonly registry: WorkbenchRegistry;
  private readonly sessions = new Map<string, ActiveBridgeSession>();

  constructor(registry: WorkbenchRegistry) {
    this.registry = registry;
  }

  public registerPlugin(reg: BridgePluginRegistration): ToolRecord[] {
    const existing = this.sessions.get(reg.bridgeId);
    if (existing) {
      if (existing.heartbeatTimer) {
        clearInterval(existing.heartbeatTimer);
      }
      if (existing.sseRes) {
        try { existing.sseRes.end(); } catch {}
      }
      for (const [, pending] of existing.pendingCalls) {
        clearTimeout(pending.timer);
        pending.reject(
          new Error(`Host software '${reg.softwareName}' reconnected; aborted previous session call.`)
        );
      }
      existing.pendingCalls.clear();
    }

    this.sessions.set(reg.bridgeId, {
      registration: reg,
      sseRes: null,
      pendingCalls: new Map(),
      nextCallSeq: 1,
    });

    this.registry.upsertDesiredServer({
      id: reg.bridgeId,
      serverType: "software_bridge",
      command: "__software_bridge__",
      args: [reg.softwareName, reg.softwareVersion],
      enabled: true,
      autoRestart: false,
    });

    this.registry.updateRuntimeState(reg.bridgeId, {
      serverType: "software_bridge",
      phase: "running",
      pid: reg.pid,
      startedAt: new Date().toISOString(),
      protocolVersion: `bridge-ipc/${reg.softwareName}-${reg.softwareVersion}`,
    });

    return this.registry.registerServerTools(reg.bridgeId, reg.tools);
  }

  public attachCommandStream(
    bridgeId: string,
    req: http.IncomingMessage,
    res: http.ServerResponse
  ): void {
    const session = this.sessions.get(bridgeId);
    if (!session) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `Bridge '${bridgeId}' is not registered.` }));
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    session.sseRes = res;

    // Heartbeat keepalive every 25 seconds to prevent idle socket dropouts
    if (session.heartbeatTimer) clearInterval(session.heartbeatTimer);
    session.heartbeatTimer = setInterval(() => {
      if (session.sseRes === res) {
        try {
          res.write(": keepalive\n\n");
        } catch {
          if (session.heartbeatTimer) clearInterval(session.heartbeatTimer);
        }
      } else {
        if (session.heartbeatTimer) clearInterval(session.heartbeatTimer);
      }
    }, 25000);
    session.heartbeatTimer.unref();

    res.on("error", () => {
      if (session.sseRes === res) {
        this.handlePluginDisconnect(bridgeId);
      }
    });

    req.on("close", () => {
      if (session.sseRes === res) {
        this.handlePluginDisconnect(bridgeId);
      }
    });
  }

  public handlePluginDisconnect(bridgeId: string): void {
    const session = this.sessions.get(bridgeId);
    if (!session) return;
    if (session.heartbeatTimer) {
      clearInterval(session.heartbeatTimer);
      session.heartbeatTimer = null;
    }
    for (const [, pending] of session.pendingCalls) {
      clearTimeout(pending.timer);
      pending.reject(
        new Error(`Host software '${bridgeId}' disconnected before completing call.`)
      );
    }
    session.pendingCalls.clear();
    this.sessions.delete(bridgeId);
    this.registry.clearServerTools(bridgeId);
    this.registry.updateRuntimeState(bridgeId, {
      phase: "stopped",
      pid: null,
      lastError: "Host software plugin disconnected",
    });
  }

  public disposeAll(): void {
    for (const [bridgeId, session] of Array.from(this.sessions.entries())) {
      if (session.heartbeatTimer) {
        clearInterval(session.heartbeatTimer);
        session.heartbeatTimer = null;
      }
      if (session.sseRes) {
        try { session.sseRes.end(); } catch {}
        try { session.sseRes.destroy(); } catch {}
      }
      this.handlePluginDisconnect(bridgeId);
    }
    this.sessions.clear();
  }

  private readonly bridgeQueues = new Map<string, Promise<unknown>>();

  public isBridgeServer(serverId: string): boolean {
    const cfg = this.registry.getDesiredServer(serverId);
    return (
      cfg?.serverType === "software_bridge" ||
      cfg?.command === "__software_bridge__" ||
      this.sessions.has(serverId)
    );
  }

  public async invokeBridgeTool(
    bridgeId: string,
    toolName: string,
    args: Record<string, unknown>,
    timeoutMs = Number(process.env.MCP_BRIDGE_TIMEOUT_MS) || 60000
  ): Promise<unknown> {
    const prevTask = this.bridgeQueues.get(bridgeId) ?? Promise.resolve();
    const currentTask = (async () => {
      try {
        await prevTask;
      } catch {
        // Prevents a previous failed call from stalling future queued calls
      }
      return this.doInvokeBridgeTool(bridgeId, toolName, args, timeoutMs);
    })();

    this.bridgeQueues.set(bridgeId, currentTask.catch(() => {}));
    return await currentTask;
  }

  private async doInvokeBridgeTool(
    bridgeId: string,
    toolName: string,
    args: Record<string, unknown>,
    timeoutMs: number
  ): Promise<unknown> {
    const session = this.sessions.get(bridgeId);
    if (!session || !session.sseRes) {
      throw new Error(
        `Host software plugin '${bridgeId}' does not have an active IPC command stream.`
      );
    }

    const callId = `bcall_${bridgeId}_${session.nextCallSeq++}`;
    const payload = {
      callId,
      bridgeId,
      toolName,
      arguments: args,
    };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        session.pendingCalls.delete(callId);
        reject(
          new Error(
            `Bridge call '${toolName}' to host software '${bridgeId}' timed out after ${timeoutMs}ms`
          )
        );
      }, timeoutMs);

      session.pendingCalls.set(callId, { resolve, reject, timer });
      try {
        session.sseRes!.write(`event: invoke\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch (writeErr: any) {
        clearTimeout(timer);
        session.pendingCalls.delete(callId);
        reject(
          new Error(
            `Failed to dispatch bridge call to '${bridgeId}': ${writeErr?.message ?? String(writeErr)}`
          )
        );
      }
    });
  }

  public submitBridgeCallback(
    bridgeId: string,
    callId: string,
    result?: unknown,
    errorMsg?: string
  ): boolean {
    const session = this.sessions.get(bridgeId);
    if (!session) return false;
    const pending = session.pendingCalls.get(callId);
    if (!pending) return false;

    clearTimeout(pending.timer);
    session.pendingCalls.delete(callId);
    if (errorMsg) {
      pending.reject(new Error(errorMsg));
    } else {
      const textOut = typeof result === "string" ? result : JSON.stringify(result);
      pending.resolve({
        content: [{ type: "text", text: textOut }],
      });
    }
    return true;
  }

  public listActiveBridges(): Array<Record<string, any>> {
    return Array.from(this.sessions.values()).map((s) => ({
      bridgeId: s.registration.bridgeId,
      softwareName: s.registration.softwareName,
      softwareVersion: s.registration.softwareVersion,
      pid: s.registration.pid,
      streamConnected: Boolean(s.sseRes),
      toolCount: s.registration.tools.length,
    }));
  }
}
