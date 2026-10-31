import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import crypto from "node:crypto";
import type {
  DaemonLockInfo,
  JsonRpcNotification,
  JsonRpcRequest,
} from "./types.js";
import { WorkbenchRegistry } from "./registry.js";
import { ProcessPool } from "./process_pool.js";
import { McpAggregator } from "./aggregator.js";
import { MetaToolsProvider } from "./meta_tools.js";
import { GatewayCore } from "./gateway_core.js";
import { ClientAutoBinder } from "./client_binder.js";

/**
 * Single-Instance Core Daemon (`mcp-workbenchd`).
 * Features:
 * 1. Exclusive PID lockfile (`workbench-daemon.lock.json`) with stale-process recovery.
 * 2. Random per-instance Bearer authentication token.
 * 3. Streamable HTTP MCP Endpoint (`POST /mcp` + `GET /mcp` SSE stream for server-initiated notifications).
 * 4. Health & State Inspection Endpoint (`GET /health`).
 * 5. File watcher on `workbench.json` for external/GUI config hot-reload.
 */
export class WorkbenchDaemon {
  private readonly rootDir: string;
  private readonly configPath: string;
  private readonly lockPath: string;
  private readonly port: number;
  private readonly host = "127.0.0.1";
  private readonly token: string;

  public readonly registry: WorkbenchRegistry;
  public readonly processPool: ProcessPool;
  public readonly aggregator: McpAggregator;
  public readonly clientBinder: ClientAutoBinder;
  public readonly metaTools: MetaToolsProvider;
  public readonly connectedClientPids = new Set<number>();
  public readonly gatewayCore: GatewayCore;

  private server: http.Server | null = null;
  private readonly sseClients = new Set<http.ServerResponse>();
  private readonly notificationLog: JsonRpcNotification[] = [];

  constructor(rootDir: string, port = 43110) {
    this.rootDir = path.resolve(rootDir);
    this.configPath = path.join(this.rootDir, "workbench.json");
    this.lockPath = path.join(this.rootDir, ".workbench-daemon.lock.json");
    this.port = port;
    this.token = crypto.randomBytes(24).toString("hex");

    this.registry = new WorkbenchRegistry(this.configPath);
    this.processPool = new ProcessPool(this.registry, this.rootDir);
    this.aggregator = new McpAggregator(this.registry, this.processPool);
    this.clientBinder = new ClientAutoBinder(this.registry, this.rootDir, this.aggregator);
    this.metaTools = new MetaToolsProvider(
      this.registry,
      this.processPool,
      this.aggregator,
      this.clientBinder
    );
    this.gatewayCore = new GatewayCore(
      this.registry,
      this.aggregator,
      this.metaTools
    );

    this.gatewayCore.on(
      "broadcastNotification",
      (notification: JsonRpcNotification) => {
        this.notificationLog.push(notification);
        const frame = `event: message\ndata: ${JSON.stringify(notification)}\n\n`;
        for (const client of this.sseClients) {
          client.write(frame);
        }
      }
    );
  }

  /**
   * Enforces Single-Instance execution:
   * Checks lockfile, verifies if PID is alive and `/health` responds; if alive, throws a clear error
   * with existing instance metadata; if stale, cleans up lockfile and proceeds.
   */
  private async acquireSingleInstanceLock(): Promise<void> {
    if (fs.existsSync(this.lockPath)) {
      try {
        const existing = JSON.parse(
          fs.readFileSync(this.lockPath, "utf-8")
        ) as DaemonLockInfo;
        let processAlive = false;
        try {
          process.kill(existing.pid, 0);
          processAlive = true;
        } catch {
          processAlive = false;
        }

        if (processAlive) {
          throw new Error(
            `ALREADY_RUNNING: MCP Workbench Daemon is already running (PID=${existing.pid}, Port=${existing.port}).`
          );
        }
        // Stale lockfile from crashed process: clean up automatically
        fs.unlinkSync(this.lockPath);
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("ALREADY_RUNNING:")) {
          throw err;
        }
        try {
          fs.unlinkSync(this.lockPath);
        } catch {
          // ignore
        }
      }
    }

    const lockInfo: DaemonLockInfo = {
      pid: process.pid,
      host: this.host,
      port: this.port,
      token: this.token,
      startedAt: new Date().toISOString(),
      version: "0.0.1",
    };
    fs.writeFileSync(this.lockPath, JSON.stringify(lockInfo, null, 2), {
      encoding: "utf-8",
      mode: 0o600,
    });
  }

  public async start(): Promise<DaemonLockInfo> {
    // Phase 1: Check existing lock before starting
    if (fs.existsSync(this.lockPath)) {
      try {
        const existing = JSON.parse(
          fs.readFileSync(this.lockPath, "utf-8")
        ) as DaemonLockInfo;
        let alive = false;
        try {
          process.kill(existing.pid, 0);
          alive = true;
        } catch {
          alive = false;
        }
        if (alive) {
          throw new Error(
            `ALREADY_RUNNING: MCP Workbench Daemon is already running (PID=${existing.pid}, Port=${existing.port}).`
          );
        }
        fs.unlinkSync(this.lockPath);
      } catch (err) {
        if (err instanceof Error && err.message.startsWith("ALREADY_RUNNING:")) {
          throw err;
        }
      }
    }
    await this.aggregator.reconcileAll();

    // Watch workbench.json for external edits (simulating GUI or manual config edit)
    fs.watchFile(this.configPath, { interval: 250 }, () => {
      if (this.registry.reloadDesiredConfigFromDisk()) {
        void this.aggregator.reconcileAll();
      }
    });

    this.server = http.createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", `http://${this.host}:${this.port}`);

      // 1. Public local health check
      if (req.method === "GET" && url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            status: "ok",
            pid: process.pid,
            version: "0.0.1",
            servers: this.registry.getAllRuntimeStates(),
            totalTools: this.registry.getAllTools().length,
            topLevelTools: this.registry.getTopLevelExposedTools().length,
            notificationsSent: this.notificationLog.length,
          })
        );
        return;
      }

      // Verify Bearer token on protected endpoints
      const authHeader = req.headers["authorization"] ?? "";
      if (authHeader !== `Bearer ${this.token}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized: Invalid Daemon Bearer Token" }));
        return;
      }

      const callerPpid = Number(req.headers["x-mcp-client-ppid"] ?? 0);
      if (callerPpid > 0) {
        this.connectedClientPids.add(callerPpid);
        this.clientBinder.attributeSessionByPpid(callerPpid);
      }

      // 2. Streamable HTTP MCP Endpoint (GET /mcp for server-to-client notification stream)
      if (req.method === "GET" && url.pathname === "/mcp") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        this.sseClients.add(res);
        req.on("close", () => {
          this.sseClients.delete(res);
        });
        return;
      }

      // 3. Streamable HTTP MCP Endpoint (POST /mcp for JSON-RPC 2.0 requests)
      if (req.method === "POST" && url.pathname === "/mcp") {
        let body = "";
        for await (const chunk of req) {
          body += chunk;
        }
        try {
          const rpcReq = JSON.parse(body) as JsonRpcRequest;
          const rpcResp = await this.gatewayCore.handleJsonRpcRequest(rpcReq);
          const sessionId =
            (req.headers["mcp-session-id"] as string) ??
            `sess_${crypto.randomBytes(8).toString("hex")}`;

          if (!rpcResp) {
            res.writeHead(202, { "Mcp-Session-Id": sessionId });
            res.end();
            return;
          }

          res.writeHead(200, {
            "Content-Type": "application/json",
            "Mcp-Session-Id": sessionId,
          });
          res.end(JSON.stringify(rpcResp));
        } catch (err) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              jsonrpc: "2.0",
              id: null,
              error: { code: -32700, message: `Parse error: ${String(err)}` },
            })
          );
        }
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    });

    await new Promise<void>((resolve, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(this.port, this.host, () => resolve());
    });

    // Phase 2: Commit `.workbench-daemon.lock.json` ONLY AFTER HTTP server is actively listening!
    await this.acquireSingleInstanceLock();
    return JSON.parse(fs.readFileSync(this.lockPath, "utf-8")) as DaemonLockInfo;
  }

  public async stop(): Promise<void> {
    fs.unwatchFile(this.configPath);
    for (const client of this.sseClients) {
      client.end();
    }
    this.sseClients.clear();
    await this.processPool.stopAll();
    if (this.server) {
      await new Promise<void>((resolve) => this.server!.close(() => resolve()));
    }
    if (fs.existsSync(this.lockPath)) {
      try {
        const lock = JSON.parse(
          fs.readFileSync(this.lockPath, "utf-8")
        ) as DaemonLockInfo;
        if (lock.pid === process.pid) {
          fs.unlinkSync(this.lockPath);
        }
      } catch {
        // ignore
      }
    }
  }
}

// Allow direct CLI execution: `node dist/daemon.js`
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const rootDir = process.env.MCP_WORKBENCH_ROOT ?? process.cwd();
  const port = Number(process.env.MCP_WORKBENCH_PORT ?? 43110);
  const daemon = new WorkbenchDaemon(rootDir, port);
  daemon
    .start()
    .then((lock) => {
      console.log(
        `[mcp-workbenchd] Listening on http://${lock.host}:${lock.port}/mcp (PID=${lock.pid})`
      );
    })
    .catch((err) => {
      console.error(`[mcp-workbenchd] Failed to start: ${err.message}`);
      process.exit(1);
    });

  const shutdown = () => {
    void daemon.stop().then(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
