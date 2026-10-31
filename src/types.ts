/**
 * Core Domain & Interface Contracts for MCP Workbench Gateway Prototype v0.0.1
 * Enforces strict separation between Desired Config State, Actual Runtime State, and Aggregated Tool Registry.
 */

export interface JsonSchema {
  type: string;
  properties?: Record<string, unknown>;
  required?: string[];
  description?: string;
  additionalProperties?: boolean;
}

/** 1. Desired State (Persisted in workbench.json) */
export interface DesiredServerConfig {
  id: string;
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

/** 2. Actual Runtime State (Held exclusively in Daemon ProcessPool & Reconciler) */
export type ServerLifecyclePhase =
  | "stopped"
  | "starting"
  | "handshaking"
  | "running"
  | "degraded"
  | "failed";

export interface ActualServerRuntimeState {
  serverId: string;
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
  /** Stable internal identifier: tool_<sha256_short(server_id + "::" + original_name)> */
  toolId: string;
  serverId: string;
  originalName: string;
  /** External name exposed to top-level MCP tools/list: <server_id>__<original_name> */
  exposedName: string;
  description: string;
  inputSchema: JsonSchema;
  /** Whether enabled by server & profile rules */
  enabled: boolean;
  /** Whether surfaced in top-level tools/list (true) or hidden for on-demand search/invoke (false) */
  exposeTopLevel: boolean;
}

/** 4. Daemon Single-Instance Lock & Runtime Metadata */
export interface DaemonLockInfo {
  pid: number;
  host: string;
  port: number;
  token: string;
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
