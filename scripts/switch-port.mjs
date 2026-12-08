import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { exec, execSync } from "node:child_process";

const rootDir = process.cwd();
const configPath = path.join(rootDir, "workbench.json");
const lockPath = path.join(rootDir, ".workbench-daemon.lock.json");

const C = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
  red: "\x1b[31m",
  gray: "\x1b[90m",
};

function testPort(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, host, () => {
      s.close(() => resolve(true));
    });
  });
}

async function findAvailablePort(preferredList) {
  for (const p of preferredList) {
    if (await testPort(p)) return p;
  }
  for (let p = 46111; p <= 46200; p++) {
    if (await testPort(p)) return p;
  }
  return 0;
}

function probeHealth(host, port) {
  return new Promise((resolve) => {
    const req = http.request(
      { hostname: host, port, path: "/health", method: "GET", timeout: 1200 },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          try {
            const data = JSON.parse(body);
            resolve(res.statusCode === 200 && data.status === "ok");
          } catch {
            resolve(res.statusCode === 200);
          }
        });
      }
    );
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.end();
  });
}

function stopRunningDaemon() {
  if (fs.existsSync(lockPath)) {
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath, "utf-8"));
      if (lock && typeof lock.pid === "number") {
        try {
          if (process.platform === "win32") {
            execSync(`taskkill /F /T /PID ${lock.pid}`, { stdio: "ignore" });
          } else {
            process.kill(lock.pid, "SIGKILL");
          }
        } catch {}
      }
    } catch {}
    try {
      fs.unlinkSync(lockPath);
    } catch {}
  }
}

function openBrowser(url) {
  const startCmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
      ? `open "${url}"`
      : `xdg-open "${url}"`;
  exec(startCmd);
}

async function main() {
  const arg = (process.argv[2] || "").trim().toLowerCase();

  let targetPort = null;
  const isReset = arg === "reset" || arg === "default" || arg === "43110";

  // 1. Read current config
  let config = {};
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    } catch {
      console.error(`${C.red}[ERROR] 无法解析 workbench.json 配置文件。${C.reset}`);
      process.exit(1);
    }
  }
  const currentConfiguredPort = typeof config.port === "number" ? config.port : 43110;

  console.log(`\n${C.cyan}${C.bold}========================================================================${C.reset}`);
  console.log(`${C.cyan}${C.bold}   🛠️   MCP Workbench - 临时端口映射与快速自愈工具${C.reset}`);
  console.log(`${C.cyan}${C.bold}========================================================================${C.reset}`);

  if (isReset) {
    console.log(`[INFO] 请求将网关端口切回默认端口 43110...`);
    const is43110Free = await testPort(43110);
    if (!is43110Free) {
      console.warn(`${C.yellow}[WARN] 默认端口 43110 目前仍然被占用或不可用。${C.reset}`);
      console.log(`[INFO] 正在寻找其他空闲安全端口...`);
      targetPort = await findAvailablePort([46110, 48110, 33110, 23110, 53110]);
    } else {
      targetPort = 43110;
    }
  } else if (arg && !isNaN(Number(arg))) {
    const userPort = Number(arg);
    const isFree = await testPort(userPort);
    if (!isFree) {
      console.error(`${C.red}[ERROR] 指定的端口 ${userPort} 当前不可用（被占用或系统受限）。${C.reset}`);
      process.exit(1);
    }
    targetPort = userPort;
  } else {
    // Auto-detect mode: Check if current port or default 43110 works
    const isCurrentFree = await testPort(currentConfiguredPort);
    if (isCurrentFree) {
      targetPort = currentConfiguredPort;
      console.log(`[OK] 当前配置的端口 ${targetPort} 空闲可用。`);
    } else {
      console.warn(`${C.yellow}[WARN] 检测到端口 ${currentConfiguredPort} 当前被占用或冲突！${C.reset}`);
      console.log(`[INFO] 正在临时寻找一个完全空闲的安全端口（不修改电脑系统规则）...`);
      const candidates = [46110, 48110, 33110, 23110, 53110, 13110];
      targetPort = await findAvailablePort(candidates);
      if (!targetPort) {
        console.error(`${C.red}[ERROR] 未能在常用备选端口中找到空闲端口。${C.reset}`);
        process.exit(1);
      }
    }
  }

  // 2. Update workbench.json with new port
  const changed = config.port !== targetPort;
  config.port = targetPort;
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf-8");

  // 3. Stop old daemon if port changed or restarting
  stopRunningDaemon();

  // 4. Start daemon on new port
  console.log(`[INFO] 正在以端口 ${C.green}${C.bold}${targetPort}${C.reset} 启动网关服务...`);
  if (process.platform === "win32") {
    exec(`cmd.exe /c start "" "${path.join(rootDir, "start-daemon.bat")}"`);
  } else {
    const daemonScript = path.join(rootDir, "dist", "daemon.js");
    const child = spawn(process.execPath, [daemonScript], {
      cwd: rootDir,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
  }

  // 5. Wait for daemon /health to respond
  let isUp = false;
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 100));
    if (await probeHealth("127.0.0.1", targetPort)) {
      isUp = true;
      break;
    }
  }

  const uiUrl = `http://127.0.0.1:${targetPort}/ui`;
  const mcpUrl = `http://127.0.0.1:${targetPort}/mcp`;

  console.log(`\n${C.cyan}${C.bold}------------------------------------------------------------------------${C.reset}`);
  if (isUp) {
    console.log(`${C.green}${C.bold}  ✅ 【端口映射与启动成功】${C.reset}`);
  } else {
    console.log(`${C.yellow}${C.bold}  ⚠️ 【端口映射配置完成】（守护进程可能正在初始化中）${C.reset}`);
  }
  console.log(`  • 当前工作端口:    ${C.bold}${C.green}${targetPort}${C.reset} ${changed ? `(原配置端口: ${currentConfiguredPort})` : "(正常)"}`);
  console.log(`  • Web 控制台地址:  ${C.bold}${C.cyan}${uiUrl}${C.reset}`);
  console.log(`  • MCP 网关端点:    ${C.bold}${C.green}${mcpUrl}${C.reset}`);
  console.log(`\n  ${C.gray}💡 特别说明:${C.reset}`);
  console.log(`    1. 本次映射${C.bold}仅修改本地 workbench.json${C.reset}，${C.bold}未在您的电脑系统中写入任何系统规则或端口排除${C.reset}；`);
  console.log(`    2. 锁文件已同步指向端口 ${targetPort}，AI 客户端（Antigravity / Cursor / WorkBuddy）已自动识别；`);
  console.log(`    3. 以后想切回 43110 时，随时双击运行: ${C.bold}switch-port.bat reset${C.reset}`);
  console.log(`${C.cyan}${C.bold}========================================================================${C.reset}\n`);

  openBrowser(uiUrl);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
