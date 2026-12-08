import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { spawn, exec } from "node:child_process";

const rootDir = process.cwd();
const lockPath = path.join(rootDir, ".workbench-daemon.lock.json");

function getActiveLock() {
  if (fs.existsSync(lockPath)) {
    try {
      const lock = JSON.parse(fs.readFileSync(lockPath, "utf-8"));
      return lock;
    } catch {}
  }
  return null;
}

function probeHealth(host, port) {
  return new Promise((resolve) => {
    const req = http.request(
      { hostname: host, port, path: "/health", method: "GET", timeout: 1500 },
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
  let lock = getActiveLock();
  let isRunning = lock ? await probeHealth(lock.host, lock.port) : false;

  if (!isRunning) {
    console.log("[INFO] MCP Workbench Daemon is starting...");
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

    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 100));
      lock = getActiveLock();
      if (lock && (await probeHealth(lock.host, lock.port))) {
        isRunning = true;
        break;
      }
    }
  }

  if (isRunning && lock) {
    const uiUrl = `http://${lock.host}:${lock.port}/ui`;
    console.log("===================================================");
    console.log("  MCP Workbench Unified Gateway (v0.3.0)");
    console.log(`  Web Console:  ${uiUrl}`);
    console.log(`  MCP Endpoint: http://${lock.host}:${lock.port}/mcp`);
    console.log("===================================================\n");
    console.log(`[INFO] Opening Web Console in default browser: ${uiUrl}`);
    openBrowser(uiUrl);
  } else {
    console.error("[ERROR] Failed to connect to MCP Workbench Daemon.");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
