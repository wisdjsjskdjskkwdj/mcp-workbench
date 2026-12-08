import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execSync } from "node:child_process";

const rootDir = process.cwd();
const lockPath = path.join(rootDir, ".workbench-daemon.lock.json");

console.log("[INFO] Stopping MCP Workbench Daemon...");

let boundPort = 43110;
let lockPid = null;
let lockHost = "127.0.0.1";
let adminSecret = "";

if (fs.existsSync(lockPath)) {
  try {
    const lock = JSON.parse(fs.readFileSync(lockPath, "utf-8"));
    if (lock && typeof lock.port === "number") boundPort = lock.port;
    if (lock && typeof lock.host === "string") lockHost = lock.host;
    if (lock && typeof lock.pid === "number") lockPid = lock.pid;
    if (lock && typeof lock.adminSecret === "string") adminSecret = lock.adminSecret;
  } catch {}
}

function isPidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function tryGracefulShutdown() {
  if (!adminSecret) return false;
  return await new Promise((resolve) => {
    const req = http.request(
      {
        hostname: lockHost,
        port: boundPort,
        path: "/admin/shutdown",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Workbench-Admin-Secret": adminSecret,
        },
        timeout: 1500,
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode === 200));
      }
    );
    req.on("error", () => resolve(false));
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.end("{}");
  });
}

async function main() {
  const gracefulOk = await tryGracefulShutdown();
  if (gracefulOk && lockPid) {
    for (let i = 0; i < 20; i++) {
      if (!isPidAlive(lockPid)) {
        console.log(`[OK] Daemon (PID ${lockPid}) exited gracefully.`);
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  // Force terminate if lockPid is still alive
  if (lockPid && isPidAlive(lockPid)) {
    try {
      if (process.platform === "win32") {
        execSync(`taskkill /F /T /PID ${lockPid}`, { stdio: "ignore", windowsHide: true });
      } else {
        process.kill(lockPid, "SIGTERM");
        await new Promise((r) => setTimeout(r, 400));
        if (isPidAlive(lockPid)) process.kill(lockPid, "SIGKILL");
      }
      console.log(`[OK] Terminated remaining daemon process tree (PID ${lockPid})`);
    } catch {}
  }

  // Fallback safety sweep: kill any process holding boundPort or default 43110
  const portsToClean = new Set([43110, boundPort]);
  for (const port of portsToClean) {
    if (process.platform === "win32") {
      try {
        const out = execSync(`netstat -aon | findstr :${port} | findstr LISTENING`, {
          encoding: "utf-8",
          windowsHide: true,
        });
        for (const line of out.split("\n")) {
          const parts = line.trim().split(/\s+/);
          const pid = parts[parts.length - 1];
          if (pid && !isNaN(Number(pid)) && Number(pid) !== process.pid) {
            try {
              execSync(`taskkill /F /T /PID ${pid}`, { stdio: "ignore", windowsHide: true });
            } catch {}
          }
        }
      } catch {}
    } else {
      try {
        const out = execSync(`lsof -ti:${port}`, { encoding: "utf-8" });
        for (const pid of out.split(/\s+/).filter(Boolean)) {
          if (Number(pid) !== process.pid) {
            try { process.kill(Number(pid), "SIGKILL"); } catch {}
          }
        }
      } catch {}
    }
  }

  if (fs.existsSync(lockPath)) {
    try { fs.unlinkSync(lockPath); } catch {}
  }

  console.log("[OK] MCP Workbench Daemon has been stopped cleanly.");
}

main().catch((err) => {
  console.error("[ERROR] Failed to stop daemon:", err);
  process.exit(1);
});
