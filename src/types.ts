/**
 * Core Domain & Interface Contracts for MCP Workbench Gateway Prototype v0.0.5
 */

export interface JsonSchema {
  type: string;
  properties?: Record<string, unknown>;
  required?: string[];
  description?: string;
  additionalProperties?: boolean;
}

export type ServerDriverType =
  | "stdio_process"
  | "virtual_openapi"
  | "software_bridge"
  | "builder_sandbox";

/** 1. Desired State (Persisted in workbench.json) */
export interface DesiredServerConfig {
  id: string;
  serverType?: ServerDriverType;
  command: string;
  args: string[];
  env?: Record<string, string>;
  cwd?: string;
  enabled: boolean;
  autoRestart?: boolean;
  highFrequencyTools?: string[];
}

export interface ProfileConfig {
  exposeMode: "all" | "high_frequency";
  enabledServers: string[];
  disabledTools: string[];
}

export interface WorkbenchDesiredConfig {
  version: string;
  activeProfile: string;
  profiles: Record<string, ProfileConfig>;
  servers: Record<string, DesiredServerConfig>;
}

/** 2. Actual Runtime State */
export type ServerLifecyclePhase =
  | "stopped"
  | "starting"
  | "handshaking"
  | "running"
  | "degraded"
  | "failed";

export interface ActualServerRuntimeState {
  serverId: string;
  serverType: ServerDriverType;
  phase: ServerLifecyclePhase;
  pid: number | null;
  startedAt: string | null;
  restartCount: number;
  lastExitCode: number | null;
  lastError: string | null;
  protocolVersion: string | null;
  recentStderr: string[];
}

/** 3. Aggregated Tool Record with Stable Internal ID */
export interface ToolRecord {
  toolId: string;
  serverId: string;
  originalName: string;
  exposedName: string;
  description: string;
  inputSchema: JsonSchema;
  enabled: boolean;
  exposeTopLevel: boolean;
}

/** 4. Daemon Single-Instance Lock & Runtime Metadata */
export interface DaemonLockInfo {
  pid: number;
  host: string;
  port: number;
  /** Agent/Shim bearer token for `/mcp` and `/bridge` */
  token: string;
  /** Separate out-of-band Human/GUI Admin Secret for `/admin/approve` (never exposed to Agent tools) */
  adminSecret: string;
  startedAt: string;
  version: string;
}

/** 5. JSON-RPC 2.0 Standard Envelopes */
export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: Record<string, unknown>;
}
