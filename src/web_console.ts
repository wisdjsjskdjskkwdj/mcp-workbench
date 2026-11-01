import type { WorkbenchRegistry } from "./registry.js";
import type { PolicyGuard } from "./policy_guard.js";
import type { SecretVault } from "./secret_vault.js";
import type { ClientAutoBinder } from "./client_binder.js";
import type { SoftwareBridge } from "./software_bridge.js";
import type { ContextProfileRouter } from "./profile_router.js";

/**
 * Production Module D (v0.3.0 Minimalist Local Edition):
 * Built-in Zero-Dependency Web Control & Human Approval Workbench (`WebConsole`).
 *
 * Design Guidelines:
 * - Minimalist Black & White palette (--bg: #000000, --card: #111111, --border: #222222, text: #ffffff / #888888)
 * - Strict Status Indicator Lights: Green (#22c55e) for Normal/Active/Running, Red (#ef4444) for Stopped/Alert
 * - 100% Localhost direct access: clean, fast, private, zero unnecessary network overhead.
 * - Responsive layout with table horizontal scroll.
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

  public getDashboardState(): Record<string, any> {
    return {
      version: "0.3.0",
      webUiEnabled: this.registry.isWebUiEnabled(),
      timestamp: new Date().toISOString(),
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

  <div id="dashboardContainer">
    <header>
      <div class="title-group">
        <h1>MCP Workbench 控制台</h1>
        <p>多驱动统一网关 · 权限策略防火墙 · 本机监控中心</p>
      </div>
      <div class="bar" style="align-items: center; margin-bottom: 0;">
        <span id="connectionBadge" class="badge">
          <span class="dot dot-ok"></span>
          <span>本机直接连接 (正常)</span>
        </span>
        <button class="secondary" onclick="refreshState()">刷新</button>
      </div>
    </header>

    <div class="grid">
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

    async function refreshState() {
      try {
        const res = await fetch('/admin/state');
        if (!res.ok) return;

        const data = await res.json();

        // 1. Pending Approvals
        const pCount = (data.pendingApprovals || []).length;
        const pDot = document.getElementById('pendingDot');
        const pCountText = document.getElementById('pendingCountText');
        if (pCount > 0) {
          pDot.className = 'dot dot-danger';
          pCountText.textContent = pCount + ' 个待确认';
        } else {
          pDot.className = 'dot dot-ok';
          pCountText.textContent = '安全无待办';
        }

        document.getElementById('pendingTable').innerHTML = (data.pendingApprovals || []).map(p =>
          '<tr><td>' + esc(p.approvalToken) + '</td><td>' + esc(p.targetTool) + '</td><td><code>' + esc(p.argsPreview) + '</code></td>' +
          '<td><button onclick="adminPost(\'/admin/approve\',{approval_token:\'' + esc(p.approvalToken) + '\'})">批准</button> ' +
          '<button class="danger" onclick="adminPost(\'/admin/reject\',{approval_token:\'' + esc(p.approvalToken) + '\'})">拒绝</button></td></tr>'
        ).join('') || '<tr><td colspan="4" style="color:var(--muted)">暂无待审批高危请求</td></tr>';

        // 2. Managed Servers
        document.getElementById('serverStats').textContent =
          '工具: ' + data.counts.tools + ' | 资源: ' + data.counts.resources + ' | 提示词: ' + data.counts.prompts;

        document.getElementById('serverTable').innerHTML = (data.servers || []).map(s => {
          const isRunning = s.phase === 'running';
          const dotHtml = isRunning ? '<span class="dot dot-ok"></span>' : '<span class="dot dot-danger"></span>';
          const statusText = isRunning ? '运行中' : (s.phase || '已停止');
          return '<tr><td><b>' + esc(s.serverId) + '</b></td><td>' + esc(s.serverType) + '</td><td>' +
            dotHtml + esc(statusText) + ' (' + Number(s.restartCount || 0) + ')</td><td>' + esc(s.pid || '-') + '</td>' +
            '<td><button class="secondary" onclick="adminPost(\'/admin/server-action\',{action:\'restart\',id:\'' + esc(s.serverId) + '\'})">重启</button></td></tr>';
        }).join('');

        // 3. Clients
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

        // 4. Policies
        document.getElementById('policyTable').innerHTML = (data.policyRules || []).map(r =>
          '<tr><td>' + esc(r.ruleId) + '</td><td><code>' + esc(r.targetTool) + '</code></td><td>' + esc(r.riskLevel) + '</td><td><code>' + esc(r.denyParamRegex || '-') + '</code></td>' +
          '<td><button class="danger" onclick="adminPost(\'/admin/policy-action\',{action:\'delete\',rule_id:\'' + esc(r.ruleId) + '\'})">删除</button></td></tr>'
        ).join('');

        // 5. Secrets
        document.getElementById('secretTable').innerHTML = (data.secrets || []).map(sec =>
          '<tr><td>' + esc(sec.key) + '</td><td><code>' + esc(sec.placeholder) + '</code></td>' +
          '<td><button class="danger" onclick="adminPost(\'/admin/secret-delete\',{key:\'' + esc(sec.key) + '\'})">删除</button></td></tr>'
        ).join('');

        // 6. Flight Recorder Audit
        document.getElementById('auditTable').innerHTML = (data.recentAuditLogs || []).slice().reverse().map(a => {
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

    // Initial load + Auto-refresh every 2.5s
    refreshState();
    setInterval(refreshState, 2500);
  </script>
</body>
</html>`;
  }
}
