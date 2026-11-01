import os from "node:os";
import type { WorkbenchRegistry } from "./registry.js";
import type { PolicyGuard } from "./policy_guard.js";
import type { SecretVault } from "./secret_vault.js";
import type { ClientAutoBinder } from "./client_binder.js";
import type { SoftwareBridge } from "./software_bridge.js";
import type { ContextProfileRouter } from "./profile_router.js";

/**
 * Production Module D (v0.3.0 Full Interactive Edition):
 * Built-in Zero-Dependency Web Control & Human Approval Workbench (`WebConsole`).
 * Supports:
 * - Host password-free Same-Origin direct access
 * - Remote / LAN device boundary control with toggle slider switch, real-time feedback toast & persistent memory
 */
export class WebConsole {
  private readonly registry: WorkbenchRegistry;
  private readonly policyGuard: PolicyGuard;
  private readonly secretVault: SecretVault;
  private readonly clientBinder: ClientAutoBinder;
  private readonly softwareBridge: SoftwareBridge;
  private readonly profileRouter?: ContextProfileRouter;

  constructor(
    registry: WorkbenchRegistry,
    policyGuard: PolicyGuard,
    secretVault: SecretVault,
    clientBinder: ClientAutoBinder,
    softwareBridge: SoftwareBridge,
    profileRouter?: ContextProfileRouter
  ) {
    this.registry = registry;
    this.policyGuard = policyGuard;
    this.secretVault = secretVault;
    this.clientBinder = clientBinder;
    this.softwareBridge = softwareBridge;
    this.profileRouter = profileRouter;
  }

  public getLanIps(): string[] {
    const interfaces = os.networkInterfaces();
    const ips: string[] = [];
    for (const name of Object.keys(interfaces)) {
      for (const net of interfaces[name] ?? []) {
        if (net.family === "IPv4" && !net.internal) {
          ips.push(net.address);
        }
      }
    }
    return ips;
  }

  public getDashboardState(): Record<string, any> {
    return {
      version: "0.3.0",
      webUiEnabled: this.registry.isWebUiEnabled(),
      timestamp: new Date().toISOString(),
      remoteAccess: {
        enabled: this.registry.isRemoteAccessEnabled(),
        secret: this.registry.getRemoteAccessSecret() || this.policyGuard.getAdminSecret(),
        lanIps: this.getLanIps(),
      },
      servers: this.registry.getAllRuntimeStates(),
      counts: {
        tools: this.registry.getAllTools().length,
        topLevelTools: this.registry.getTopLevelExposedTools().length,
        resources: this.registry.getAllResources().length,
        prompts: this.registry.getAllPrompts().length,
      },
      pendingApprovals: this.policyGuard.listPendingApprovals(),
      policyRules: this.policyGuard.listPolicyRules(),
      profiles: this.profileRouter ? this.profileRouter.listProfiles() : [],
      secrets: this.secretVault.listSecretKeys(),
      bridges: this.softwareBridge.listActiveBridges(),
      clients: this.clientBinder.scanClients(),
      recentAuditLogs: this.policyGuard.getAuditLogs(30),
    };
  }

  public renderHtmlConsole(port: number): string {
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MCP Workbench Control Center v0.3.0</title>
  <style>
    :root {
      --bg: #0f172a;
      --card: #1e293b;
      --border: #334155;
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --ok: #22c55e;
      --warn: #f59e0b;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 24px;
      line-height: 1.5;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid var(--border);
      padding-bottom: 16px;
      margin-bottom: 24px;
    }
    .badge {
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      background: #1e3a8a;
      color: var(--accent);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(380px, 1fr));
      gap: 20px;
      margin-bottom: 24px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 18px;
    }
    .card h2 {
      font-size: 15px;
      color: var(--accent);
      margin-bottom: 12px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      text-align: left;
      padding: 8px;
      border-bottom: 1px solid var(--border);
    }
    th { color: var(--muted); font-weight: 500; }
    button {
      background: var(--accent);
      color: #0f172a;
      border: none;
      border-radius: 6px;
      padding: 5px 10px;
      font-weight: 600;
      cursor: pointer;
      font-size: 12px;
      transition: all 0.15s ease;
    }
    button:hover { filter: brightness(1.1); }
    button:active { transform: scale(0.97); }
    button.danger { background: var(--danger); color: #fff; }
    button.secondary { background: #475569; color: #fff; }
    input, select {
      background: #0f172a;
      border: 1px solid var(--border);
      color: var(--text);
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 12px;
    }
    .bar { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }

    /* Modern Toggle Slider Switch */
    .switch {
      position: relative;
      display: inline-block;
      width: 48px;
      height: 26px;
      flex-shrink: 0;
    }
    .switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .slider {
      position: absolute;
      cursor: pointer;
      top: 0; left: 0; right: 0; bottom: 0;
      background-color: #334155;
      transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.15);
    }
    .slider:before {
      position: absolute;
      content: "";
      height: 18px;
      width: 18px;
      left: 3px;
      bottom: 3px;
      background-color: #ffffff;
      transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
      border-radius: 50%;
      box-shadow: 0 2px 4px rgba(0, 0, 0, 0.35);
    }
    input:checked + .slider {
      background-color: #22c55e;
      border-color: #16a34a;
      box-shadow: 0 0 12px rgba(34, 197, 94, 0.45);
    }
    input:checked + .slider:before {
      transform: translateX(22px);
    }

    /* Floating Real-Time Feedback Toast Banner */
    #toast {
      position: fixed;
      top: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(-20px);
      background: #15803d;
      color: #fff;
      padding: 10px 22px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 12px 30px -4px rgba(0, 0, 0, 0.6);
      border: 1px solid rgba(255, 255, 255, 0.2);
      z-index: 10000;
      opacity: 0;
      pointer-events: none;
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      display: flex;
      align-items: center;
      gap: 8px;
    }
    #toast.show {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
      pointer-events: auto;
    }
  </style>
</head>
<body>
  <div id="toast"></div>

  <header>
    <div>
      <h1>MCP Workbench Control Center <span class="badge">v0.3.0 Production</span></h1>
      <p style="color: var(--muted); font-size: 13px;">Unified 4-Driver Gateway · Live Hold-and-Release Approval · SecretVault · Client Auto-Binder</p>
    </div>
    <div class="bar" style="align-items: center;">
      <span id="connectionBadge" class="badge" style="background: rgba(34, 197, 94, 0.2); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.4); padding: 5px 12px;">● 连接检测中...</span>
      <button onclick="refreshState()">🔄 刷新面板</button>
    </div>
  </header>

  <div class="grid">
    <div class="card">
      <h2><span>待审批高危操作 (Live Hold & Token Queue)</span><span id="pendingCount">0</span></h2>
      <table>
        <thead><tr><th>Token</th><th>目标工具</th><th>参数摘要</th><th>决策</th></tr></thead>
        <tbody id="pendingTable"><tr><td colspan="4" style="color:var(--muted)">暂无待审批高危请求</td></tr></tbody>
      </table>
    </div>

    <div class="card">
      <h2><span>受管服务矩阵 (4 Driver Types)</span><span id="serverStats"></span></h2>
      <table>
        <thead><tr><th>Server ID</th><th>驱动</th><th>状态 (重启数)</th><th>PID</th><th>操作</th></tr></thead>
        <tbody id="serverTable"></tbody>
      </table>
    </div>

    <div class="card" style="border: 1px solid rgba(56, 189, 248, 0.3);">
      <h2>
        <span>局域网 / 外部设备连接管理</span>
        <span id="remoteAccessBadge"></span>
      </h2>
      <div style="font-size:13px; color:var(--muted); margin-bottom:14px;">
        允许手机、平板或其他设备通过局域网连接控制台与 MCP 网关。具备设置记忆持久化功能。
      </div>

      <!-- Real interactive toggle switch with instant visual feedback -->
      <div style="display:flex; align-items:center; justify-content:space-between; background:#0f172a; padding:12px 16px; border-radius:10px; border:1px solid var(--border); margin-bottom:12px;">
        <div style="display:flex; flex-direction:column; gap:3px;">
          <b style="font-size:13px; color:var(--text); display:flex; align-items:center; gap:6px;">
            局域网外机访问开关
          </b>
          <span id="remoteStatusText" style="font-size:12px; color:var(--muted);">
            正在检测开关状态...
          </span>
        </div>
        <label class="switch">
          <input type="checkbox" id="remoteSwitchCheckbox" onchange="onRemoteSwitchChanged(this.checked)" />
          <span class="slider"></span>
        </label>
      </div>

      <!-- LAN details accordion -->
      <div id="remoteDetails" style="display:none; transition: all 0.3s ease; background:#090d16; padding:14px; border-radius:10px; border:1px solid rgba(34, 197, 94, 0.3); font-size:13px;">
        <div style="margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <div><b>局域网访问地址：</b> <code id="lanUrlText" style="color:var(--accent); font-size:13px;"></code></div>
          <button class="secondary" style="padding:2px 8px; font-size:11px;" onclick="copyLanUrl()">复制地址</button>
        </div>
        <div style="margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:6px;">
          <div><b>外机连接密钥：</b> <code id="lanSecretText" style="color:#f59e0b; font-size:13px;"></code></div>
          <button class="secondary" style="padding:2px 8px; font-size:11px;" onclick="copyLanSecret()">复制密钥</button>
        </div>
        <div style="display:flex; align-items:center; justify-content:space-between; padding-top:8px; border-top:1px dashed var(--border); flex-wrap:wrap; gap:8px;">
          <div><b style="color:#4ade80;">📱 外机免密直连链接：</b> <span style="font-size:11px; color:var(--muted);">(发到手机直接点开，免输密码)</span></div>
          <button style="padding:4px 10px; font-size:12px; background:#22c55e; color:#fff;" onclick="copyLanShareUrl()">📋 一键复制直连链接</button>
        </div>
      </div>
    </div>

    <div class="card">
      <h2><span>AI 客户端自动探测与绑定 (L1~L4 Funnel)</span></h2>
      <table>
        <thead><tr><th>客户端</th><th>探测层级</th><th>状态</th><th>操作</th></tr></thead>
        <tbody id="clientTable"></tbody>
      </table>
    </div>

    <div class="card">
      <h2><span>权限防火墙规则 (PolicyGuard)</span></h2>
      <div class="bar">
        <input id="polId" placeholder="规则ID" style="width:90px" />
        <input id="polTarget" placeholder="目标工具 (如 *)" style="width:130px" />
        <select id="polRisk"><option value="safe">safe</option><option value="mutating">mutating</option><option value="destructive">destructive</option></select>
        <input id="polRegex" placeholder="禁用正则 (可选)" style="width:120px" />
        <button onclick="addPolicyRule()">添加规则</button>
      </div>
      <table>
        <thead><tr><th>ID</th><th>目标</th><th>等级</th><th>正则围栏</th><th>操作</th></tr></thead>
        <tbody id="policyTable"></tbody>
      </table>
    </div>

    <div class="card">
      <h2><span>本地密钥保险箱 (SecretVault AES-256-GCM)</span></h2>
      <div class="bar">
        <input id="secKey" placeholder="变量名 (如 GITHUB_TOKEN)" />
        <input id="secVal" type="password" placeholder="密钥明文" />
        <button onclick="saveSecret()">加密存入</button>
      </div>
      <table>
        <thead><tr><th>密钥名称</th><th>配置占位符</th><th>操作</th></tr></thead>
        <tbody id="secretTable"></tbody>
      </table>
    </div>
  </div>

  <div class="card">
    <h2><span>黑匣子调用审计瀑布流 (Flight Recorder)</span></h2>
    <table>
      <thead><tr><th>时间</th><th>工具名</th><th>风险等级</th><th>决策</th><th>耗时</th><th>脱敏参数摘要</th></tr></thead>
      <tbody id="auditTable"></tbody>
    </table>
  </div>

  <div id="loginModal" style="display:none; position:fixed; inset:0; background:rgba(0,0,0,0.8); backdrop-filter:blur(6px); z-index:9999; justify-content:center; align-items:center;">
    <div style="background:var(--card); border:1px solid var(--border); border-radius:12px; padding:24px; max-width:440px; width:92%; box-shadow:0 20px 25px -5px rgba(0,0,0,0.6);">
      <h3 style="color:var(--accent); margin-bottom:8px; font-size:16px;">🔒 局域网外机安全验证</h3>
      <p style="font-size:13px; color:var(--muted); margin-bottom:16px; line-height:1.5;">
        检测到您正在从外机设备或局域网访问。请输入主机的管理员密钥 (Admin Secret) 以进入控制台：
      </p>
      <input id="remoteSecretInput" type="password" placeholder="请输入 Admin Secret" style="width:100%; margin-bottom:14px; padding:8px 12px; font-size:13px;" />
      <div style="display:flex; justify-content:flex-end; gap:8px;">
        <button onclick="submitRemoteSecret()" style="padding:6px 16px;">验证登录</button>
      </div>
    </div>
  </div>

  <script>
    const PORT = ${port};
    const isLocalHost = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
    let globalRemoteAccess = { enabled: false, secret: '', lanIps: [] };

    (function initAuth() {
      const params = new URLSearchParams(window.location.search);
      const urlSecret = params.get('admin_secret');
      if (urlSecret) {
        sessionStorage.setItem('wb_admin_secret', urlSecret);
        window.history.replaceState({}, document.title, window.location.pathname);
      }
    })();

    function showToast(msg, isSuccess = true) {
      const toast = document.getElementById('toast');
      toast.textContent = msg;
      toast.style.background = isSuccess ? '#15803d' : '#b45309';
      toast.style.borderColor = isSuccess ? '#22c55e' : '#f59e0b';
      toast.className = 'show';
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => {
        toast.className = '';
      }, 2600);
    }

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function getAdminSecretHeader() {
      return sessionStorage.getItem('wb_admin_secret') || '';
    }

    function showLoginModal() {
      document.getElementById('loginModal').style.display = 'flex';
    }

    function submitRemoteSecret() {
      const val = document.getElementById('remoteSecretInput').value.trim();
      if (!val) return;
      sessionStorage.setItem('wb_admin_secret', val);
      document.getElementById('loginModal').style.display = 'none';
      refreshState();
    }

    async function adminPost(path, payload) {
      try {
        const headers = { 'Content-Type': 'application/json' };
        const sec = getAdminSecretHeader();
        if (sec) headers['X-Workbench-Admin-Secret'] = sec;
        const res = await fetch(path, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload)
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          showToast(err.message || err.error || '操作失败', false);
        }
      } catch (err) {
        console.error('adminPost failed:', err);
      }
      await refreshState();
    }

    async function onRemoteSwitchChanged(checked) {
      const checkbox = document.getElementById('remoteSwitchCheckbox');
      const statusText = document.getElementById('remoteStatusText');
      statusText.innerHTML = '<span style="color:var(--accent);">⏳ 正在同步设置并保存...</span>';
      checkbox.disabled = true;

      try {
        const headers = { 'Content-Type': 'application/json' };
        const sec = getAdminSecretHeader();
        if (sec) headers['X-Workbench-Admin-Secret'] = sec;
        const res = await fetch('/admin/remote-access', {
          method: 'POST',
          headers,
          body: JSON.stringify({ enabled: checked })
        });
        if (res.ok) {
          if (checked) {
            showToast('✓ 局域网访问已开启！设置已保存记忆，外机可通过密钥接入。', true);
          } else {
            showToast('✕ 局域网访问已关闭！设置已保存记忆，所有外机彻底 403 阻断。', false);
          }
        } else {
          checkbox.checked = !checked;
          showToast('切换失败，请检查连接', false);
        }
      } catch (err) {
        checkbox.checked = !checked;
        showToast('网络错误: ' + err.message, false);
      } finally {
        checkbox.disabled = false;
        await refreshState();
      }
    }

    function copyLanUrl() {
      const primaryIp = (globalRemoteAccess.lanIps && globalRemoteAccess.lanIps[0]) || window.location.hostname;
      const lanUrl = 'http://' + primaryIp + ':' + PORT + '/ui';
      navigator.clipboard.writeText(lanUrl);
      showToast('📋 局域网访问地址已复制到剪贴板！', true);
    }

    function copyLanSecret() {
      if (globalRemoteAccess.secret) {
        navigator.clipboard.writeText(globalRemoteAccess.secret);
        showToast('🔑 外机连接密钥已复制到剪贴板！', true);
      }
    }

    function copyLanShareUrl() {
      const primaryIp = (globalRemoteAccess.lanIps && globalRemoteAccess.lanIps[0]) || window.location.hostname;
      const shareUrl = 'http://' + primaryIp + ':' + PORT + '/ui?admin_secret=' + encodeURIComponent(globalRemoteAccess.secret || '');
      navigator.clipboard.writeText(shareUrl);
      showToast('📱 外机一键免密直连链接已复制！可直接发送给手机/平板。', true);
    }

    async function refreshState() {
      try {
        const headers = {};
        const sec = getAdminSecretHeader();
        if (sec) headers['X-Workbench-Admin-Secret'] = sec;
        const res = await fetch('/admin/state', { headers });
        if (!res.ok) {
          if (res.status === 403 && !isLocalHost) {
            showLoginModal();
          }
          return;
        }
        document.getElementById('loginModal').style.display = 'none';
        const data = await res.json();
        globalRemoteAccess = data.remoteAccess || { enabled: false, secret: '', lanIps: [] };

        // 1. Connection status badge
        const connBadge = document.getElementById('connectionBadge');
        if (isLocalHost) {
          connBadge.innerHTML = '● 本机免密直接连接 (Host Direct)';
          connBadge.style.background = 'rgba(34, 197, 94, 0.2)';
          connBadge.style.color = '#4ade80';
        } else {
          connBadge.innerHTML = '🔒 外机已鉴权连接 (Remote Authenticated)';
          connBadge.style.background = 'rgba(56, 189, 248, 0.2)';
          connBadge.style.color = '#38bdf8';
        }

        // 2. Remote Access Switch & Details
        const rEnabled = Boolean(globalRemoteAccess.enabled);
        const rBadge = document.getElementById('remoteAccessBadge');
        const rStatusText = document.getElementById('remoteStatusText');
        const rDetails = document.getElementById('remoteDetails');
        const checkbox = document.getElementById('remoteSwitchCheckbox');

        if (!checkbox.disabled) {
          checkbox.checked = rEnabled;
        }

        if (rEnabled) {
          rBadge.innerHTML = '<span class="badge" style="background:rgba(34,197,94,0.2); color:#4ade80;">✓ 局域网已开启</span>';
          rStatusText.innerHTML = '<span style="color:#4ade80; font-weight:500;">✓ 已允许外部设备连接 (设置已记忆保存)</span>';
          rDetails.style.display = 'block';

          const primaryIp = (globalRemoteAccess.lanIps && globalRemoteAccess.lanIps[0]) || window.location.hostname;
          const lanUrl = 'http://' + primaryIp + ':' + PORT + '/ui';
          document.getElementById('lanUrlText').textContent = lanUrl;
          document.getElementById('lanSecretText').textContent = globalRemoteAccess.secret || '(已配置)';
        } else {
          rBadge.innerHTML = '<span class="badge" style="background:#451a03; color:#fbbf24;">✕ 仅本机模式</span>';
          rStatusText.innerHTML = '<span style="color:var(--muted);">✕ 外部请求彻底阻断 (403 严格保护)</span>';
          rDetails.style.display = 'none';
        }

        // 3. Pending Approvals
        document.getElementById('pendingCount').textContent = data.pendingApprovals.length;
        document.getElementById('serverStats').textContent =
          'Tools: ' + data.counts.tools + ' | Res: ' + data.counts.resources + ' | Prompts: ' + data.counts.prompts;

        document.getElementById('pendingTable').innerHTML = data.pendingApprovals.map(p =>
          '<tr><td>' + esc(p.approvalToken) + '</td><td>' + esc(p.targetTool) + '</td><td><code>' + esc(p.argsPreview) + '</code></td>' +
          '<td><button onclick="adminPost(\'/admin/approve\',{approval_token:\'' + esc(p.approvalToken) + '\'})">批准</button> ' +
          '<button class="danger" onclick="adminPost(\'/admin/reject\',{approval_token:\'' + esc(p.approvalToken) + '\'})">拒绝</button></td></tr>'
        ).join('') || '<tr><td colspan="4" style="color:var(--muted)">暂无待审批高危请求</td></tr>';

        // 4. Managed Servers
        document.getElementById('serverTable').innerHTML = data.servers.map(s =>
          '<tr><td><b>' + esc(s.serverId) + '</b></td><td>' + esc(s.serverType) + '</td><td>' + esc(s.phase) +
          ' (' + Number(s.restartCount || 0) + ')</td><td>' + esc(s.pid || '-') + '</td>' +
          '<td><button class="secondary" onclick="adminPost(\'/admin/server-action\',{action:\'restart\',id:\'' + esc(s.serverId) + '\'})">重启</button></td></tr>'
        ).join('');

        // 5. Clients
        document.getElementById('clientTable').innerHTML = (data.clients || []).map(c =>
          '<tr><td><b>' + esc(c.displayName) + '</b></td><td>' + esc(c.discoveryLayer) + '</td><td>' + esc(c.status) + '</td>' +
          '<td>' + (c.status === 'bound'
            ? '<button class="danger" onclick="adminPost(\'/admin/client-action\',{action:\'unbind\',client_id:\'' + esc(c.clientId) + '\'})">解绑还原</button>'
            : '<button onclick="adminPost(\'/admin/client-action\',{action:\'bind\',client_id:\'' + esc(c.clientId) + '\'})">一键接管</button>') +
          '</td></tr>'
        ).join('');

        // 6. Policies
        document.getElementById('policyTable').innerHTML = (data.policyRules || []).map(r =>
          '<tr><td>' + esc(r.ruleId) + '</td><td><code>' + esc(r.targetTool) + '</code></td><td>' + esc(r.riskLevel) + '</td><td><code>' + esc(r.denyParamRegex || '-') + '</code></td>' +
          '<td><button class="danger" onclick="adminPost(\'/admin/policy-action\',{action:\'delete\',rule_id:\'' + esc(r.ruleId) + '\'})">删除</button></td></tr>'
        ).join('');

        // 7. Secrets
        document.getElementById('secretTable').innerHTML = data.secrets.map(sec =>
          '<tr><td>' + esc(sec.key) + '</td><td><code>' + esc(sec.placeholder) + '</code></td>' +
          '<td><button class="danger" onclick="adminPost(\'/admin/secret-delete\',{key:\'' + esc(sec.key) + '\'})">删除</button></td></tr>'
        ).join('');

        // 8. Flight Recorder Audit
        document.getElementById('auditTable').innerHTML = data.recentAuditLogs.slice().reverse().map(a =>
          '<tr><td>' + esc(a.timestamp.slice(11, 19)) + '</td><td>' + esc(a.toolName) + '</td><td>' + esc(a.riskLevel) + '</td><td>' +
          esc(a.decision) + '</td><td>' + Number(a.durationMs) + 'ms</td><td><code>' + esc(a.argsPreview) + '</code></td></tr>'
        ).join('');
      } catch (err) {
        console.error('Failed to refresh state:', err);
      }
    }

    function addPolicyRule() {
      const ruleId = document.getElementById('polId').value.trim();
      const targetTool = document.getElementById('polTarget').value.trim() || '*';
      const riskLevel = document.getElementById('polRisk').value;
      const denyParamRegex = document.getElementById('polRegex').value.trim() || undefined;
      if (!ruleId) return;
      adminPost('/admin/policy-action', {
        action: 'upsert',
        rule_id: ruleId,
        target_tool: targetTool,
        risk_level: riskLevel,
        deny_param_regex: denyParamRegex,
        require_approval: riskLevel === 'destructive'
      });
    }

    function saveSecret() {
      const key = document.getElementById('secKey').value.trim();
      const value = document.getElementById('secVal').value;
      if (!key || !value) return;
      adminPost('/admin/secrets', { key, value });
      document.getElementById('secVal').value = '';
    }

    // Initial fetch + Auto-refresh every 2.5s for live status updates
    refreshState();
    setInterval(refreshState, 2500);
  </script>
</body>
</html>`;
  }
}
