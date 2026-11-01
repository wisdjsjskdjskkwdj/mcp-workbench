import os from "node:os";
import type { WorkbenchRegistry } from "./registry.js";
import type { PolicyGuard } from "./policy_guard.js";
import type { SecretVault } from "./secret_vault.js";
import type { ClientAutoBinder } from "./client_binder.js";
import type { SoftwareBridge } from "./software_bridge.js";
import type { ContextProfileRouter } from "./profile_router.js";

/**
 * Production Module D (v0.3.0 Minimalist Edition):
 * Built-in Zero-Dependency Web Control & Human Approval Workbench (`WebConsole`).
 *
 * Design Guidelines:
 * - Minimalist Black & White palette (--bg: #000000, --card: #111111, --border: #222222, text: #ffffff / #888888)
 * - Strict Status Indicator Lights: Green (#22c55e) for Normal/Active/Running, Red (#ef4444) for Stopped/Blocked/Alert
 * - 100% Password-Free on LAN: Remote access is controlled solely by the host toggle switch.
 *   When ON: All LAN devices connect directly with zero passwords or authentication modals.
 *   When OFF: External devices are strictly 403 Forbidden.
 * - Mobile responsive layout with table horizontal scroll.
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

  /**
   * Minimalist Black & White 403 Forbidden page returned to external devices
   * when LAN remote access switch is turned OFF on the host.
   */
  public renderForbiddenHtml(): string {
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>访问受限 - 403 Forbidden</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background: #000000;
      color: #ffffff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
    }
    .box {
      background: #111111;
      border: 1px solid #222222;
      border-radius: 12px;
      padding: 36px 32px;
      max-width: 420px;
      width: 100%;
      text-align: center;
    }
    .dot {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: #ef4444;
      box-shadow: 0 0 10px rgba(239, 68, 68, 0.6);
      margin-bottom: 16px;
    }
    h1 { font-size: 18px; font-weight: 600; margin-bottom: 10px; }
    p { font-size: 13px; color: #888888; line-height: 1.6; }
    .code { font-size: 11px; color: #555555; margin-top: 24px; letter-spacing: 0.5px; }
  </style>
</head>
<body>
  <div class="box">
    <div class="dot"></div>
    <h1>访问受限</h1>
    <p>主机当前已关闭局域网外部设备远程访问。<br />如需连接，请在电脑端控制面板中开启「局域网外部设备访问」开关。</p>
    <div class="code">403 FORBIDDEN · MCP WORKBENCH</div>
  </div>
</body>
</html>`;
  }

  public renderHtmlConsole(port: number): string {
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>MCP Workbench 控制台 (MCP Workbench Control Center)</title>
  <style>
    :root {
      --bg: #000000;
      --card: #111111;
      --border: #222222;
      --border-focus: #444444;
      --text: #ffffff;
      --muted: #888888;
      --dim: #555555;
      --ok: #22c55e;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
      background: var(--bg);
      color: var(--text);
      padding: 24px;
      line-height: 1.5;
      min-height: 100vh;
    }
    @media (max-width: 768px) {
      body { padding: 12px; }
    }

    /* Status Dot System: ONLY status dots carry color */
    .dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      margin-right: 6px;
      vertical-align: middle;
      flex-shrink: 0;
    }
    .dot-ok {
      background: var(--ok);
      box-shadow: 0 0 8px rgba(34, 197, 94, 0.6);
    }
    .dot-danger {
      background: var(--danger);
      box-shadow: 0 0 8px rgba(239, 68, 68, 0.6);
    }

    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid var(--border);
      padding-bottom: 16px;
      margin-bottom: 24px;
      flex-wrap: wrap;
      gap: 12px;
    }
    .title-group h1 {
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.3px;
    }
    .title-group p {
      font-size: 12px;
      color: var(--muted);
      margin-top: 2px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 12px;
      background: #181818;
      border: 1px solid var(--border);
      color: var(--text);
    }

    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
      gap: 18px;
      margin-bottom: 24px;
    }
    @media (max-width: 640px) {
      .grid { grid-template-columns: 1fr; }
    }

    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 18px;
    }
    .card h2 {
      font-size: 14px;
      font-weight: 600;
      color: var(--text);
      margin-bottom: 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .table-container {
      width: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      white-space: nowrap;
    }
    th, td {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
    }
    th {
      color: var(--muted);
      font-weight: 500;
      font-size: 12px;
    }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 12px;
      color: #cccccc;
      background: #181818;
      padding: 2px 5px;
      border-radius: 4px;
      border: 1px solid #222222;
    }

    /* Buttons: Minimalist Black & White */
    button {
      background: #ffffff;
      color: #000000;
      border: none;
      border-radius: 6px;
      padding: 5px 12px;
      font-weight: 600;
      cursor: pointer;
      font-size: 12px;
      transition: opacity 0.15s ease;
    }
    button:hover { opacity: 0.88; }
    button:active { opacity: 0.75; }
    button.secondary {
      background: #1a1a1a;
      color: #ffffff;
      border: 1px solid var(--border);
    }
    button.secondary:hover {
      background: #262626;
      border-color: #383838;
    }
    button.danger {
      background: var(--danger);
      color: #ffffff;
    }

    input, select {
      background: #000000;
      border: 1px solid var(--border);
      color: var(--text);
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 12px;
      outline: none;
    }
    input:focus, select:focus {
      border-color: var(--border-focus);
    }
    .bar { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }

    /* Minimalist Toggle Switch */
    .switch {
      position: relative;
      display: inline-block;
      width: 44px;
      height: 24px;
      flex-shrink: 0;
    }
    .switch input { opacity: 0; width: 0; height: 0; }
    .slider {
      position: absolute;
      cursor: pointer;
      top: 0; left: 0; right: 0; bottom: 0;
      background-color: #222222;
      transition: all 0.2s ease;
      border-radius: 999px;
      border: 1px solid #333333;
    }
    .slider:before {
      position: absolute;
      content: "";
      height: 16px;
      width: 16px;
      left: 3px;
      bottom: 3px;
      background-color: #888888;
      transition: all 0.2s ease;
      border-radius: 50%;
    }
    input:checked + .slider {
      background-color: #15803d;
      border-color: var(--ok);
    }
    input:checked + .slider:before {
      transform: translateX(20px);
      background-color: #ffffff;
    }

    /* Minimalist Toast Feedback */
    #toast {
      position: fixed;
      top: 20px;
      left: 50%;
      transform: translateX(-50%) translateY(-20px);
      background: #161616;
      border: 1px solid #333333;
      color: #ffffff;
      padding: 9px 18px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      box-shadow: 0 10px 25px rgba(0,0,0,0.8);
      z-index: 10000;
      pointer-events: none;
      opacity: 0;
      transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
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
  <div id="toast"><span id="toastDot" class="dot dot-ok"></span><span id="toastMsg"></span></div>

  <!-- Main Workbench Dashboard View (Always Direct & Password-Free on LAN) -->
  <div id="dashboardContainer">
    <header>
      <div class="title-group">
        <h1>MCP Workbench 控制台</h1>
        <p>多驱动统一网关 · 权限策略防火墙 · 状态监控中心</p>
      </div>
      <div class="bar" style="align-items: center; margin-bottom: 0;">
        <span id="connectionBadge" class="badge">
          <span id="connectionDot" class="dot dot-ok"></span>
          <span id="connectionText">检测中...</span>
        </span>
        <button class="secondary" onclick="refreshState()">刷新</button>
      </div>
    </header>

    <div class="grid">
      <!-- Remote Access Control Card (Zero Password, Controlled by Host Switch) -->
      <div class="card" style="grid-column: 1 / -1;">
        <h2>
          <span>局域网外部设备访问</span>
          <span id="remoteAccessBadge"></span>
        </h2>
        <div style="font-size: 13px; color: var(--muted); margin-bottom: 14px;">
          控制是否允许同一 Wi-Fi 或局域网下的手机、平板或其他电脑免密直接连接。设置自动持久化记忆。
        </div>

        <div style="display: flex; align-items: center; justify-content: space-between; background: #080808; padding: 14px 16px; border-radius: 8px; border: 1px solid var(--border); margin-bottom: 12px; flex-wrap: wrap; gap: 12px;">
          <div>
            <div style="font-size: 13px; font-weight: 600; margin-bottom: 2px;">外部设备免密访问开关</div>
            <div id="remoteStatusText" style="font-size: 12px; color: var(--muted);">正在读取...</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="remoteSwitchCheckbox" onchange="onRemoteSwitchChanged(this.checked)" />
            <span class="slider"></span>
          </label>
        </div>

        <!-- Connection Details (Address & Direct Usage) -->
        <div id="remoteDetails" style="display: none; background: #080808; padding: 14px 16px; border-radius: 8px; border: 1px solid var(--border); font-size: 13px;">
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
            <div>
              <span style="color: var(--muted);">局域网直接访问地址：</span>
              <code id="lanUrlText" style="font-size: 13px; font-weight: 600;"></code>
              <span style="font-size: 11px; color: var(--dim); margin-left: 8px;">(同一 Wi-Fi 下任何设备直接打开即可，无需密码)</span>
            </div>
            <button onclick="copyLanUrl()">复制地址</button>
          </div>
        </div>
      </div>

      <!-- Pending High-Risk Approvals -->
      <div class="card">
        <h2>
          <span>待审批高危操作</span>
          <span id="pendingBadge" class="badge"><span id="pendingDot" class="dot dot-ok"></span><span id="pendingCountText">0</span></span>
        </h2>
        <div class="table-container">
          <table>
            <thead><tr><th>Token</th><th>目标工具</th><th>参数预览</th><th>操作</th></tr></thead>
            <tbody id="pendingTable"><tr><td colspan="4" style="color:var(--muted)">暂无待审批高危请求</td></tr></tbody>
          </table>
        </div>
      </div>

      <!-- Managed Server Matrix -->
      <div class="card">
        <h2>
          <span>受管服务矩阵</span>
          <span id="serverStats" style="font-size: 12px; font-weight: normal; color: var(--muted);"></span>
        </h2>
        <div class="table-container">
          <table>
            <thead><tr><th>服务 ID</th><th>驱动类型</th><th>状态 (重启数)</th><th>PID</th><th>操作</th></tr></thead>
            <tbody id="serverTable"></tbody>
          </table>
        </div>
      </div>

      <!-- Client Binder Funnel -->
      <div class="card">
        <h2><span>AI 客户端自动探测</span></h2>
        <div class="table-container">
          <table>
            <thead><tr><th>客户端</th><th>探测层级</th><th>状态</th><th>操作</th></tr></thead>
            <tbody id="clientTable"></tbody>
          </table>
        </div>
      </div>

      <!-- Policy Guard Rules -->
      <div class="card">
        <h2><span>权限防火墙规则</span></h2>
        <div class="bar">
          <input id="polId" placeholder="规则ID" style="width:90px" />
          <input id="polTarget" placeholder="目标工具 (如 *)" style="width:120px" />
          <select id="polRisk"><option value="safe">safe</option><option value="mutating">mutating</option><option value="destructive">destructive</option></select>
          <input id="polRegex" placeholder="禁用正则 (可选)" style="width:110px" />
          <button onclick="addPolicyRule()">添加</button>
        </div>
        <div class="table-container">
          <table>
            <thead><tr><th>ID</th><th>目标</th><th>等级</th><th>正则围栏</th><th>操作</th></tr></thead>
            <tbody id="policyTable"></tbody>
          </table>
        </div>
      </div>

      <!-- Secret Vault -->
      <div class="card">
        <h2><span>本地密钥保险箱 (SecretVault)</span></h2>
        <div class="bar">
          <input id="secKey" placeholder="变量名 (如 GITHUB_TOKEN)" />
          <input id="secVal" type="password" placeholder="密钥明文" />
          <button onclick="saveSecret()">存入</button>
        </div>
        <div class="table-container">
          <table>
            <thead><tr><th>密钥名称</th><th>配置占位符</th><th>操作</th></tr></thead>
            <tbody id="secretTable"></tbody>
          </table>
        </div>
      </div>

      <!-- Flight Recorder -->
      <div class="card" style="grid-column: 1 / -1;">
        <h2><span>调用审计记录</span></h2>
        <div class="table-container">
          <table>
            <thead><tr><th>时间</th><th>工具名</th><th>风险等级</th><th>决策</th><th>耗时</th><th>参数摘要</th></tr></thead>
            <tbody id="auditTable"></tbody>
          </table>
        </div>
      </div>
    </div>
  </div>

  <script>
    const PORT = ${port};
    const isLocalHost = window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
    let globalRemoteAccess = { enabled: false, lanIps: [] };

    function showToast(msg, isSuccess = true) {
      const toast = document.getElementById('toast');
      const toastDot = document.getElementById('toastDot');
      const toastMsg = document.getElementById('toastMsg');
      toastDot.className = isSuccess ? 'dot dot-ok' : 'dot dot-danger';
      toastMsg.textContent = msg;
      toast.className = 'show';
      clearTimeout(window.__toastTimer);
      window.__toastTimer = setTimeout(() => {
        toast.className = '';
      }, 2500);
    }

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    async function adminPost(path, payload) {
      try {
        const res = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
      statusText.innerHTML = '<span style="color:var(--muted);">正在保存设置...</span>';
      checkbox.disabled = true;

      try {
        const res = await fetch('/admin/remote-access', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: checked })
        });
        if (res.ok) {
          if (checked) {
            showToast('已开启外部设备免密访问', true);
          } else {
            showToast('已关闭外部设备访问 (已阻断 403)', false);
          }
        } else {
          checkbox.checked = !checked;
          showToast('设置保存失败', false);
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
      showToast('访问地址已复制');
    }

    async function refreshState() {
      try {
        const res = await fetch('/admin/state');
        if (!res.ok) return;

        const data = await res.json();
        globalRemoteAccess = data.remoteAccess || { enabled: false, lanIps: [] };

        // 1. Connection status badge
        const connDot = document.getElementById('connectionDot');
        const connText = document.getElementById('connectionText');
        if (isLocalHost) {
          connDot.className = 'dot dot-ok';
          connText.textContent = '本机连接 (正常)';
        } else {
          connDot.className = 'dot dot-ok';
          connText.textContent = '局域网免密连接 (正常)';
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
          rBadge.innerHTML = '<span class="badge"><span class="dot dot-ok"></span>允许免密直连</span>';
          rStatusText.innerHTML = '<span class="dot dot-ok"></span><span style="color:#ffffff;">允许外部设备免密连接 (设置已记忆保存)</span>';
          rDetails.style.display = 'block';

          const primaryIp = (globalRemoteAccess.lanIps && globalRemoteAccess.lanIps[0]) || window.location.hostname;
          document.getElementById('lanUrlText').textContent = 'http://' + primaryIp + ':' + PORT + '/ui';
        } else {
          rBadge.innerHTML = '<span class="badge"><span class="dot dot-danger"></span>已彻底阻断</span>';
          rStatusText.innerHTML = '<span class="dot dot-danger"></span><span style="color:var(--muted);">已彻底阻断外部连接 (403 严格保护)</span>';
          rDetails.style.display = 'none';
        }

        // 3. Pending Approvals
        const pCount = data.pendingApprovals.length;
        const pDot = document.getElementById('pendingDot');
        const pCountText = document.getElementById('pendingCountText');
        if (pCount > 0) {
          pDot.className = 'dot dot-danger';
          pCountText.textContent = pCount + ' 个待确认';
        } else {
          pDot.className = 'dot dot-ok';
          pCountText.textContent = '安全无待办';
        }

        document.getElementById('pendingTable').innerHTML = data.pendingApprovals.map(p =>
          '<tr><td>' + esc(p.approvalToken) + '</td><td>' + esc(p.targetTool) + '</td><td><code>' + esc(p.argsPreview) + '</code></td>' +
          '<td><button onclick="adminPost(\'/admin/approve\',{approval_token:\'' + esc(p.approvalToken) + '\'})">批准</button> ' +
          '<button class="danger" onclick="adminPost(\'/admin/reject\',{approval_token:\'' + esc(p.approvalToken) + '\'})">拒绝</button></td></tr>'
        ).join('') || '<tr><td colspan="4" style="color:var(--muted)">暂无待审批高危请求</td></tr>';

        // 4. Managed Servers
        document.getElementById('serverStats').textContent =
          '工具: ' + data.counts.tools + ' | 资源: ' + data.counts.resources + ' | 提示词: ' + data.counts.prompts;

        document.getElementById('serverTable').innerHTML = data.servers.map(s => {
          const isRunning = s.phase === 'running';
          const dotHtml = isRunning ? '<span class="dot dot-ok"></span>' : '<span class="dot dot-danger"></span>';
          const statusText = isRunning ? '运行中' : (s.phase || '已停止');
          return '<tr><td><b>' + esc(s.serverId) + '</b></td><td>' + esc(s.serverType) + '</td><td>' +
            dotHtml + esc(statusText) + ' (' + Number(s.restartCount || 0) + ')</td><td>' + esc(s.pid || '-') + '</td>' +
            '<td><button class="secondary" onclick="adminPost(\'/admin/server-action\',{action:\'restart\',id:\'' + esc(s.serverId) + '\'})">重启</button></td></tr>';
        }).join('');

        // 5. Clients
        document.getElementById('clientTable').innerHTML = (data.clients || []).map(c => {
          const isBound = c.status === 'bound';
          const dotHtml = isBound ? '<span class="dot dot-ok"></span>' : '<span class="dot dot-danger"></span>';
          const label = isBound ? '已配置' : '未配置';
          return '<tr><td><b>' + esc(c.displayName) + '</b></td><td>' + esc(c.discoveryLayer) + '</td><td>' +
            dotHtml + label + '</td><td>' +
            (isBound
              ? '<button class="danger" onclick="adminPost(\'/admin/client-action\',{action:\'unbind\',client_id:\'' + esc(c.clientId) + '\'})">解绑</button>'
              : '<button onclick="adminPost(\'/admin/client-action\',{action:\'bind\',client_id:\'' + esc(c.clientId) + '\'})">绑定</button>') +
            '</td></tr>';
        }).join('');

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
        document.getElementById('auditTable').innerHTML = data.recentAuditLogs.slice().reverse().map(a => {
          const isAllowed = a.decision === 'allowed' || a.decision === 'approved';
          const decDot = isAllowed ? '<span class="dot dot-ok"></span>' : '<span class="dot dot-danger"></span>';
          const isSafe = a.riskLevel === 'safe';
          const riskDot = isSafe ? '<span class="dot dot-ok"></span>' : '<span class="dot dot-danger"></span>';
          return '<tr><td>' + esc(a.timestamp.slice(11, 19)) + '</td><td>' + esc(a.toolName) + '</td><td>' +
            riskDot + esc(a.riskLevel) + '</td><td>' +
            decDot + esc(a.decision) + '</td><td>' + Number(a.durationMs) + 'ms</td><td><code>' + esc(a.argsPreview) + '</code></td></tr>';
        }).join('');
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

    // Initial load
    refreshState();
    setInterval(refreshState, 2500);
  </script>
</body>
</html>`;
  }
}
