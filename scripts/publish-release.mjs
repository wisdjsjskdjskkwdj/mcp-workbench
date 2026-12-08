import fs from "node:fs";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";

const OWNER = "wisdjsjskdjskkwdj";
const REPO = "mcp-workbench";
const TAG = process.env.RELEASE_TAG || "v0.3.0";
const RELEASE_DIR = process.env.RELEASE_DIR || "F:\\mcp_workbench";

const ASSETS = [
  "mcp_workbench_windows.zip",
  "mcp_workbench_macos.tar.gz",
  "mcp_workbench_macos.zip",
  "mcp_workbench_linux.tar.gz",
  "mcp_workbench_linux.zip",
  "MCP_Workbench_教学文档.pdf",
];

function getGitProxy() {
  for (const key of ["http.https://github.com.proxy", "http.proxy", "https.proxy"]) {
    try {
      const val = execFileSync("git", ["config", "--get", key], { encoding: "utf-8" }).trim();
      if (val) return val;
    } catch {}
  }
  return process.env.HTTPS_PROXY || process.env.HTTP_PROXY || "socks5h://127.0.0.1:10808";
}

function getGithubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN.trim();
  const res = spawnSync("git", ["credential", "fill"], {
    input: "protocol=https\nhost=github.com\n\n",
    encoding: "utf-8",
    windowsHide: true,
  });
  if (res.status !== 0 || !res.stdout) return "";
  for (const line of res.stdout.split(/\r?\n/)) {
    if (line.startsWith("password=")) {
      return line.slice("password=".length).trim();
    }
  }
  return "";
}

function curlProxyArgs(proxyUrl) {
  if (!proxyUrl) return [];
  if (proxyUrl.startsWith("socks5h://")) {
    return ["--socks5-hostname", proxyUrl.slice("socks5h://".length)];
  }
  if (proxyUrl.startsWith("socks5://")) {
    return ["--socks5", proxyUrl.slice("socks5://".length)];
  }
  return ["-x", proxyUrl];
}

function curlJson(method, url, token, proxyUrl, bodyObj = null) {
  const args = [
    "-sS",
    "-X",
    method,
    ...curlProxyArgs(proxyUrl),
    "-H",
    "Accept: application/vnd.github+json",
    "-H",
    `Authorization: Bearer ${token}`,
    "-H",
    "User-Agent: mcp-workbench-release-publisher",
    "-H",
    "X-GitHub-Api-Version: 2022-11-28",
  ];
  if (bodyObj !== null) {
    args.push("-H", "Content-Type: application/json", "-d", JSON.stringify(bodyObj));
  }
  args.push("-w", "\n%{http_code}", url);
  const out = execFileSync("curl.exe", args, { encoding: "utf-8", maxBuffer: 16 * 1024 * 1024 });
  const idx = out.lastIndexOf("\n");
  const status = Number(out.slice(idx + 1).trim());
  const rawBody = out.slice(0, idx).trim();
  const json = rawBody ? JSON.parse(rawBody) : null;
  return { status, json };
}

function uploadAsset(uploadUrlTemplate, filePath, token, proxyUrl) {
  const fileName = path.basename(filePath);
  const baseUpload = uploadUrlTemplate.replace(/\{.*$/, "");
  const targetUrl = `${baseUpload}?name=${encodeURIComponent(fileName)}`;
  const contentType = fileName.endsWith(".zip")
    ? "application/zip"
    : fileName.endsWith(".tar.gz")
      ? "application/gzip"
      : fileName.endsWith(".pdf")
        ? "application/pdf"
        : "application/octet-stream";

  const args = [
    "-sS",
    "-X",
    "POST",
    ...curlProxyArgs(proxyUrl),
    "-H",
    "Accept: application/vnd.github+json",
    "-H",
    `Authorization: Bearer ${token}`,
    "-H",
    "User-Agent: mcp-workbench-release-publisher",
    "-H",
    `Content-Type: ${contentType}`,
    "--data-binary",
    "@-",
    "-w",
    "\n%{http_code}",
    targetUrl,
  ];
  const out = execFileSync("curl.exe", args, {
    input: fs.readFileSync(filePath),
    encoding: "utf-8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const idx = out.lastIndexOf("\n");
  const status = Number(out.slice(idx + 1).trim());
  const rawBody = out.slice(0, idx).trim();
  const json = rawBody ? JSON.parse(rawBody) : null;
  return { status, json };
}

function main() {
  const proxyUrl = getGitProxy();
  const token = getGithubToken();
  if (!token) {
    console.error("[ERROR] No GitHub token found in git credential manager or GITHUB_TOKEN.");
    process.exit(1);
  }

  console.log(`[INFO] Publishing GitHub Release ${TAG} via proxy ${proxyUrl}...`);
  const tagUrl = `https://api.github.com/repos/${OWNER}/${REPO}/releases/tags/${encodeURIComponent(TAG)}`;
  let relRes = curlJson("GET", tagUrl, token, proxyUrl);

  const releaseNotes = [
    "## MCP Workbench v0.3.0 更新说明",
    "- 优化网关退出与子进程销毁生命周期：修复 HTTP Keep-Alive 阻塞关闭、清理重连定时器与心跳、刷盘审计日志、改进 `stop-daemon.mjs` 优雅停机流程。",
    "- 优化客户端挂载与解绑逻辑：优先识别 Antigravity 全局配置 `~/.gemini/config/mcp_config.json`、支持磁盘状态漂移实时校验、无备份时也能精准移除挂载配置、支持独占/共存模式与自动探测项隐藏/恢复。",
    "- 完善 Web 控制台交互：新增原生 `<dialog>` 确认弹窗、受管服务单项移除与批量清理非运行项、审计记录单条清除与全量清空、工具关键词过滤与调试输出清除等操作。",
  ].join("\n");

  let release = relRes.status === 200 ? relRes.json : null;
  if (!release) {
    const createUrl = `https://api.github.com/repos/${OWNER}/${REPO}/releases`;
    const created = curlJson("POST", createUrl, token, proxyUrl, {
      tag_name: TAG,
      target_commitish: "main",
      name: `MCP Workbench ${TAG}`,
      body: releaseNotes,
      draft: false,
      prerelease: false,
    });
    if (created.status < 200 || created.status >= 300) {
      console.error("[ERROR] Failed to create release:", created.status, JSON.stringify(created.json));
      process.exit(1);
    }
    release = created.json;
    console.log(`[OK] Created release ${TAG}: ${release.html_url}`);
  } else {
    const patchUrl = `https://api.github.com/repos/${OWNER}/${REPO}/releases/${release.id}`;
    curlJson("PATCH", patchUrl, token, proxyUrl, {
      name: `MCP Workbench ${TAG}`,
      body: releaseNotes,
    });
    console.log(`[OK] Updating existing release ${TAG}: ${release.html_url}`);
  }

  const existingAssets = Array.isArray(release.assets) ? release.assets : [];
  for (const assetName of ASSETS) {
    const filePath = path.join(RELEASE_DIR, assetName);
    if (!fs.existsSync(filePath)) {
      console.warn(`[WARN] Asset missing, skipped: ${filePath}`);
      continue;
    }
    const dup = existingAssets.find((a) => a.name === assetName);
    if (dup) {
      const delUrl = `https://api.github.com/repos/${OWNER}/${REPO}/releases/assets/${dup.id}`;
      curlJson("DELETE", delUrl, token, proxyUrl);
    }
    console.log(`[INFO] Uploading ${assetName}...`);
    const up = uploadAsset(release.upload_url, filePath, token, proxyUrl);
    if (up.status < 200 || up.status >= 300) {
      console.error(`[ERROR] Upload failed for ${assetName}:`, up.status, JSON.stringify(up.json));
      process.exit(1);
    }
    console.log(`[OK] Uploaded ${assetName} (${(fs.statSync(filePath).size / 1024 / 1024).toFixed(2)} MB)`);
  }

  console.log(`[SUCCESS] Release published: ${release.html_url}`);
}

main();
