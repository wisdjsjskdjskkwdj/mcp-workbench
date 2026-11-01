import type { WorkbenchRegistry } from "./registry.js";
import type { PolicyGuard } from "./policy_guard.js";
import type { SecretVault } from "./secret_vault.js";
import type { ClientAutoBinder } from "./client_binder.js";
import type { SoftwareBridge } from "./software_bridge.js";
import type { ContextProfileRouter } from "./profile_router.js";

/**
 * Production Module D (v0.2.0 Full Interactive Edition):
 * Built-in Zero-Dependency Web Control & Human Approval Workbench (`WebConsole`).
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
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MCP Workbench Control Center v0.2.0</title>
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
    }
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
  </style>
</head>
<body>
  <header>
    <div>
      <h1>MCP Workbench Control Center <span class="badge">v0.2.0 Production</span></h1>
      <p style="color: var(--muted); font-size: 13px;">Unified 4-Driver Gateway · Live Hold-and-Release Approval · SecretVault · Client Auto-Binder</p>
    </div>
    <div class="bar">
      <input id="adminSecret" type="password" placeholder="粘贴 adminSecret" style="width: 280px;" />
      <button onclick="refreshState()">刷新面板</button>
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

  <script>
    const PORT = ${port};
    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }
    function getSecret() {
      const val = document.getElementById('adminSecret').value.trim();
      if (val) sessionStorage.setItem('wb_admin_secret', val);
      return val;
    }
    async function adminPost(path, payload) {
      await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Workbench-Admin-Secret': getSecret() },
        body: JSON.stringify(payload)
      });
      await refreshState();
    }
    async function refreshState() {
      const res = await fetch('/admin/state', { headers: { 'X-Workbench-Admin-Secret': getSecret() } });
      if (!res.ok) return;
      const data = await res.json();
      document.getElementById('pendingCount').textContent = data.pendingApprovals.length;
      document.getElementById('serverStats').textContent =
        'Tools: ' + data.counts.tools + ' | Res: ' + data.counts.resources + ' | Prompts: ' + data.counts.prompts;

      document.getElementById('pendingTable').innerHTML = data.pendingApprovals.map(p =>
        '<tr><td>' + esc(p.approvalToken) + '</td><td>' + esc(p.targetTool) + '</td><td><code>' + esc(p.argsPreview) + '</code></td>' +
        '<td><button onclick="adminPost(\'/admin/approve\',{approval_token:\'' + esc(p.approvalToken) + '\'})">批准</button> ' +
        '<button class="danger" onclick="adminPost(\'/admin/reject\',{approval_token:\'' + esc(p.approvalToken) + '\'})">拒绝</button></td></tr>'
      ).join('') || '<tr><td colspan="4" style="color:var(--muted)">暂无待审批高危请求</td></tr>';

      document.getElementById('serverTable').innerHTML = data.servers.map(s =>
        '<tr><td><b>' + esc(s.serverId) + '</b></td><td>' + esc(s.serverType) + '</td><td>' + esc(s.phase) +
        ' (' + Number(s.restartCount || 0) + ')</td><td>' + esc(s.pid || '-') + '</td>' +
        '<td><button class="secondary" onclick="adminPost(\'/admin/server-action\',{action:\'restart\',id:\'' + esc(s.serverId) + '\'})">重启</button></td></tr>'
      ).join('');

      document.getElementById('clientTable').innerHTML = (data.clients || []).map(c =>
        '<tr><td><b>' + esc(c.displayName) + '</b></td><td>' + esc(c.discoveryLayer) + '</td><td>' + esc(c.status) + '</td>' +
        '<td>' + (c.status === 'bound'
          ? '<button class="danger" onclick="adminPost(\'/admin/client-action\',{action:\'unbind\',client_id:\'' + esc(c.clientId) + '\'})">解绑还原</button>'
          : '<button onclick="adminPost(\'/admin/client-action\',{action:\'bind\',client_id:\'' + esc(c.clientId) + '\'})">一键接管</button>') +
        '</td></tr>'
      ).join('');

      document.getElementById('policyTable').innerHTML = (data.policyRules || []).map(r =>
        '<tr><td>' + esc(r.ruleId) + '</td><td><code>' + esc(r.targetTool) + '</code></td><td>' + esc(r.riskLevel) + '</td><td><code>' + esc(r.denyParamRegex || '-') + '</code></td>' +
        '<td><button class="danger" onclick="adminPost(\'/admin/policy-action\',{action:\'delete\',rule_id:\'' + esc(r.ruleId) + '\'})">删除</button></td></tr>'
      ).join('');

      document.getElementById('secretTable').innerHTML = data.secrets.map(sec =>
        '<tr><td>' + esc(sec.key) + '</td><td><code>' + esc(sec.placeholder) + '</code></td>' +
        '<td><button class="danger" onclick="adminPost(\'/admin/secret-delete\',{key:\'' + esc(sec.key) + '\'})">删除</button></td></tr>'
      ).join('');

      document.getElementById('auditTable').innerHTML = data.recentAuditLogs.slice().reverse().map(a =>
        '<tr><td>' + esc(a.timestamp.slice(11, 19)) + '</td><td>' + esc(a.toolName) + '</td><td>' + esc(a.riskLevel) + '</td><td>' +
        esc(a.decision) + '</td><td>' + Number(a.durationMs) + 'ms</td><td><code>' + esc(a.argsPreview) + '</code></td></tr>'
      ).join('');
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
    (function initSecretFromUrl() {
      const params = new URLSearchParams(window.location.search);
      const urlSec = params.get('admin_secret');
      if (urlSec) {
        sessionStorage.setItem('wb_admin_secret', urlSec);
        window.history.replaceState({}, document.title, '/ui');
      }
      const saved = sessionStorage.getItem('wb_admin_secret');
      if (saved) {
        document.getElementById('adminSecret').value = saved;
        refreshState();
      }
    })();
  </script>
</body>
</html>`;
  }
}
