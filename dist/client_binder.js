import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";









/**
 * Engine 0 (v0.0.3): Client Discovery, Safe Surgical Config Binder & Post-Bind Session Tracker.
 * Resolves the 3 Client-Binder conflicts:
 * 1. Separates Pre-Bind Discovery Funnel (L1~L4) from Post-Bind Session Attribution (`ppid`).
 * 2. Protects against Write-Back Overwrite Race on `exit_overwrite` clients when they are currently running.
 * 3. Prevents Takeover Blackout by enabling and reconciling runnable imported MCP servers immediately.
 */
export class ClientAutoBinder {




  adapters = new Map();
  bindings = new Map();
  activeSessionsByPpid = new Map();

  constructor(registry, rootDir, aggregator) {
    this.registry = registry;
    this.rootDir = path.resolve(rootDir);
    this.aggregator = aggregator;
    this.shimScriptPath = path.join(this.rootDir, "dist", "stdio_shim.js");
    this.registerBuiltinAdapters();
  }

  registerBuiltinAdapters() {
    const home = os.homedir();
    const appData = process.env.APPDATA ?? path.join(home, "AppData", "Roaming");
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");

    const builtins = [
      {
        clientId: "claude-code",
        displayName: "Claude Code CLI",
        processKeywords: ["claude", "claude-code"],
        defaultConfigCandidates: [path.join(home, ".claude.json")],
        defaultInstallDirs: [path.join(localAppData, "Programs", "claude-code")],
        configFormat: "json_mcpServers",
        reloadBehavior: "exit_overwrite",
        portableConfigRelPath: ".claude.json",
      },
      {
        clientId: "cursor",
        displayName: "Cursor IDE",
        processKeywords: ["cursor", "Cursor.exe"],
        defaultConfigCandidates: [path.join(home, ".cursor", "mcp.json")],
        defaultInstallDirs: [
          path.join(localAppData, "Programs", "cursor"),
          "/Applications/Cursor.app",
        ],
        configFormat: "json_mcpServers",
        reloadBehavior: "hot_watch",
        portableConfigRelPath: "mcp.json",
      },
      {
        clientId: "claude-desktop",
        displayName: "Claude Desktop",
        processKeywords: ["Claude.exe", "Claude"],
        defaultConfigCandidates: [
          path.join(appData, "Claude", "claude_desktop_config.json"),
          path.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json"),
        ],
        defaultInstallDirs: [
          path.join(localAppData, "AnthropicClaude"),
          "/Applications/Claude.app",
        ],
        configFormat: "json_mcpServers",
        reloadBehavior: "hot_watch",
        portableConfigRelPath: "claude_desktop_config.json",
      },
      {
        clientId: "windsurf",
        displayName: "Windsurf IDE",
        processKeywords: ["windsurf", "Windsurf.exe"],
        defaultConfigCandidates: [
          path.join(home, ".codeium", "windsurf", "mcp_config.json"),
        ],
        defaultInstallDirs: [
          path.join(localAppData, "Programs", "windsurf"),
          "/Applications/Windsurf.app",
        ],
        configFormat: "json_mcpServers",
        reloadBehavior: "hot_watch",
        portableConfigRelPath: "mcp_config.json",
      },
    ];

    for (const adapter of builtins) {
      this.adapters.set(adapter.clientId, adapter);
    }
  }

  registerCustomAdapter(recipe) {
    this.adapters.set(recipe.clientId, recipe);
  }

  inspectRunningProcesses() {
    const results = [];

    if (process.platform === "win32") {
      try {
        const raw = execSync(
          'powershell -NoProfile -Command "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress"',
          { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true }
        );
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          if (!item) continue;
          results.push({
            pid: Number(item.ProcessId ?? 0),
            ppid: Number(item.ParentProcessId ?? 0),
            command: String(item.Name ?? ""),
            args: String(item.CommandLine ?? ""),
            executablePath: item.ExecutablePath ? String(item.ExecutablePath) : null,
            cwd: null,
          });
        }
        return results;
      } catch {
        return results;
      }
    }

    try {
      const out = execSync("ps -eo pid,ppid,comm,args", {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      for (const line of out.split("\n").slice(1)) {
        const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
        if (m) {
          results.push({
            pid: Number(m[1]),
            ppid: Number(m[2]),
            command: m[3],
            args: m[4],
            executablePath: null,
            cwd: null,
          });
        }
      }
    } catch {
      // ignore
    }
    return results;
  }

  resolveConfigFromProcess(
    adapter,
    proc) {
    const directConfigMatch = proc.args.match(
      /--(?:mcp-config|config)=["']?([^"'\s]+)["']?/
    );
    if (directConfigMatch) {
      const cfgPath = path.resolve(proc.cwd ?? this.rootDir, directConfigMatch[1]);
      return {
        installPath: proc.executablePath ?? proc.cwd,
        configPath: cfgPath,
      };
    }

    const dataDirMatch = proc.args.match(
      /--(?:user-data-dir|config-dir|data-dir)=["']?([^"'\s]+)["']?/
    );
    if (dataDirMatch) {
      const baseDir = path.resolve(proc.cwd ?? this.rootDir, dataDirMatch[1]);
      return {
        installPath: proc.executablePath ?? baseDir,
        configPath: path.join(baseDir, adapter.portableConfigRelPath),
      };
    }

    const scriptPathMatch = proc.args.match(/(\S+\.(?:js|mjs|exe|app))/i);
    const installBase = scriptPathMatch
      ? path.dirname(path.resolve(proc.cwd ?? this.rootDir, scriptPathMatch[1]))
      : proc.executablePath
        ? path.dirname(proc.executablePath)
        : proc.cwd;

    if (installBase) {
      const portableCandidate = path.join(
        installBase,
        adapter.portableConfigRelPath
      );
      if (fs.existsSync(portableCandidate)) {
        return {
          installPath: installBase,
          configPath: portableCandidate,
        };
      }
    }

    return null;
  }

  /**
   * Executes the 4-Layer Pre-Bind Discovery Funnel (L1 Standard -> L2 Pre-provision -> L3 Runtime Process -> L4 Manual).
   */
  scanClients() {
    const runningProcs = this.inspectRunningProcesses();
    const results = [];

    for (const adapter of this.adapters.values()) {
      const existing = this.bindings.get(adapter.clientId);
      if (existing && existing.status === "bound") {
        results.push(existing);
        continue;
      }

      let foundConfigPath = null;
      let foundInstallPath = null;
      let layer = "NONE";
      let detectedPid = null;

      // Check if process is currently running (used for both L3 discovery and write-back safety check)
      for (const proc of runningProcs) {
        if (proc.pid === process.pid) continue;

        // Check if the process executable or main script matches adapter keywords
        const isNode = proc.command.toLowerCase().startsWith("node");
        let targetSubject = proc.command;
        if (isNode) {
          const scriptMatch = proc.args.match(/(\S+\.(?:js|mjs|cjs|ts))/i);
          targetSubject = scriptMatch ? path.basename(scriptMatch[1]) : proc.command;
        } else if (proc.executablePath) {
          targetSubject = path.basename(proc.executablePath);
        }

        const isMatch = adapter.processKeywords.some((kw) =>
          targetSubject.toLowerCase().includes(kw.toLowerCase())
        );

        if (isMatch) {
          detectedPid = proc.pid;
          const derived = this.resolveConfigFromProcess(adapter, proc);
          if (derived && derived.configPath) {
            foundInstallPath = derived.installPath;
            foundConfigPath = derived.configPath;
            layer = "L3_RUNTIME_PROCESS";
          }
          break;
        }
      }

      // Layer 1: Standard Config File Paths (if L3 didn't override with a custom flag)
      if (!foundConfigPath) {
        for (const candidate of adapter.defaultConfigCandidates) {
          if (fs.existsSync(candidate)) {
            foundConfigPath = candidate;
            layer = "L1_STANDARD_PATH";
            break;
          }
        }
      }

      // Layer 2: Pre-provisioning for newly installed software
      if (!foundConfigPath) {
        for (const installDir of adapter.defaultInstallDirs) {
          if (fs.existsSync(installDir)) {
            foundInstallPath = installDir;
            foundConfigPath = adapter.defaultConfigCandidates[0];
            layer = "L2_INSTALL_PREPROVISION";
            break;
          }
        }
      }

      const statusRecord = {
        clientId: adapter.clientId,
        displayName: adapter.displayName,
        status: foundConfigPath ? "detected_unbound" : "needs_manual_path",
        discoveryLayer: layer,
        detectedPid,
        reloadBehavior: adapter.reloadBehavior,
        installPath: foundInstallPath,
        configPath: foundConfigPath,
        backupPath: foundConfigPath ? `${foundConfigPath}.workbench.bak` : null,
        importedServers: [],
        warning:
          detectedPid && adapter.reloadBehavior === "exit_overwrite"
            ? `Process (PID=${detectedPid}) is currently running and may overwrite its config on exit. Close it before binding or pass force=true.`
            : null,
      };
      this.bindings.set(adapter.clientId, statusRecord);
      results.push(statusRecord);
    }

    return results;
  }

  /**
   * Post-Bind Session Attribution: identifies which already-bound host Agent launched `StdioShim` via `process.ppid`.
   */
  attributeSessionByPpid(ppid) {
    if (!ppid || ppid <= 0) return null;
    if (this.activeSessionsByPpid.has(ppid)) {
      return this.activeSessionsByPpid.get(ppid);
    }
    const procs = this.inspectRunningProcesses();
    const match = procs.find((p) => p.pid === ppid);
    const clientName = match ? match.command : `pid_${ppid}`;
    const attribution = {
      ppid,
      clientName,
      executablePath: match?.executablePath ?? null,
      resolvedProfile: "default",
      firstSeenAt: new Date().toISOString(),
    };
    this.activeSessionsByPpid.set(ppid, attribution);
    return attribution;
  }

  getActiveSessionAttributions() {
    return Array.from(this.activeSessionsByPpid.values());
  }

  /**
   * Surgically binds a client with Write-Back Race Protection and Zero-Blackout Takeover:
   * - If `adapter.reloadBehavior === "exit_overwrite"` and the process is currently running (`detectedPid !== null`)
   *   and `force` is false, returns status `"staged_wait_exit"` instead of risking a write-back overwrite!
   * - Supports `mode: "exclusive" | "side_by_side"` (default `"exclusive"` with automatic server import & startup).
   */
  async bindClient(
    clientId,
    manualPath,
    options = {}
  ) {
    const adapter = this.adapters.get(clientId);
    if (!adapter) {
      throw new Error(`Unknown client adapter '${clientId}'.`);
    }

    this.scanClients();
    const current = this.bindings.get(clientId);

    let targetConfigPath = current.configPath;
    let discoveryLayer = current.discoveryLayer;
    let installPath = current.installPath;

    // Layer 4: Manual Path Resolution
    if (manualPath) {
      const resolvedManual = path.resolve(manualPath);
      if (
        resolvedManual.endsWith(".json") ||
        resolvedManual.endsWith(".toml")
      ) {
        targetConfigPath = resolvedManual;
        installPath = path.dirname(resolvedManual);
      } else if (
        fs.existsSync(resolvedManual) &&
        fs.statSync(resolvedManual).isDirectory()
      ) {
        installPath = resolvedManual;
        targetConfigPath = path.join(
          resolvedManual,
          adapter.portableConfigRelPath
        );
      } else {
        installPath = path.dirname(resolvedManual);
        targetConfigPath = path.join(
          installPath,
          adapter.portableConfigRelPath
        );
      }
      discoveryLayer = "L4_MANUAL_PATH";
    }

    if (!targetConfigPath) {
      throw new Error(
        `Could not automatically locate '${adapter.displayName}'. Start '${adapter.displayName}' (for L3 runtime detection) or provide 'manual_path'.`
      );
    }

    // Conflict 1 Fix: Write-Back Race Protection for `exit_overwrite` clients
    if (
      current.detectedPid !== null &&
      adapter.reloadBehavior === "exit_overwrite" &&
      !options.force
    ) {
      const staged = {
        ...current,
        status: "staged_wait_exit",
        discoveryLayer: discoveryLayer,
        installPath,
        configPath: targetConfigPath,
        warning: `Client '${adapter.displayName}' (PID=${current.detectedPid}) overwrites config on exit. Binding is staged; close client or pass force=true.`,
      };
      this.bindings.set(clientId, staged);
      return staged;
    }

    fs.mkdirSync(path.dirname(targetConfigPath), { recursive: true });
    const backupPath = `${targetConfigPath}.workbench.bak`;

    let rootObj = {};
    if (fs.existsSync(targetConfigPath)) {
      const rawContent = fs.readFileSync(targetConfigPath, "utf-8");
      if (!fs.existsSync(backupPath)) {
        fs.writeFileSync(backupPath, rawContent, "utf-8");
      }
      try {
        rootObj = JSON.parse(rawContent);
      } catch {
        rootObj = {};
      }
    }

    const existingMcpServers = (rootObj.mcpServers ?? {});
    const importedServers = [];

    for (const [srvName, srvDef] of Object.entries(existingMcpServers)) {
      if (srvName === "mcp-workbench" || !srvDef || !srvDef.command) continue;
      if (!this.registry.getDesiredServer(srvName)) {
        // Conflict 2 Fix: Enable runnable imported servers immediately and reconcile so zero tools go dark!
        const shouldAutoStart = options.autoStartImported !== false;
        const importedConfig = {
          id: srvName,
          command: String(srvDef.command),
          args: Array.isArray(srvDef.args) ? srvDef.args.map(String) : [],
          env: srvDef.env ?? {},
          enabled: shouldAutoStart,
          autoRestart: true,
        };
        this.registry.upsertDesiredServer(importedConfig);
      }
      importedServers.push(srvName);
    }

    if (this.aggregator && options.autoStartImported !== false) {
      try {
        await this.aggregator.reconcileAll();
      } catch {
        // Non-fatal if an imported legacy server binary is missing; runtime state records the failure
      }
    }

    const workbenchEntry = {
      command: "node",
      args: [this.shimScriptPath],
      env: {
        MCP_WORKBENCH_ROOT: this.rootDir,
      },
    };

    if (options.mode === "side_by_side") {
      rootObj.mcpServers = {
        ...existingMcpServers,
        "mcp-workbench": workbenchEntry,
      };
    } else {
      rootObj.mcpServers = {
        "mcp-workbench": workbenchEntry,
      };
    }

    const tmpFile = `${targetConfigPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpFile, JSON.stringify(rootObj, null, 2), "utf-8");
    fs.renameSync(tmpFile, targetConfigPath);

    const updatedStatus = {
      clientId: adapter.clientId,
      displayName: adapter.displayName,
      status: "bound",
      discoveryLayer: discoveryLayer,
      detectedPid: current.detectedPid,
      reloadBehavior: adapter.reloadBehavior,
      installPath,
      configPath: targetConfigPath,
      backupPath,
      importedServers,
      warning:
        current.detectedPid !== null
          ? `Client is currently running (PID=${current.detectedPid}); reload MCP servers or restart client to apply.`
          : null,
    };
    this.bindings.set(clientId, updatedStatus);
    return updatedStatus;
  }

  unbindClient(clientId) {
    const bound = this.bindings.get(clientId);
    if (!bound || !bound.configPath) return false;
    if (bound.backupPath && fs.existsSync(bound.backupPath)) {
      fs.copyFileSync(bound.backupPath, bound.configPath);
      fs.unlinkSync(bound.backupPath);
    }
    bound.status = "detected_unbound";
    return true;
  }
}
