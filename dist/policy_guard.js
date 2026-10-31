import crypto from "node:crypto";
import { assertSafeIdentifier } from "./types.js";









/**
 * Module 3 (v0.0.5): Permission Firewall, Parameter Sandbox Fence & Out-of-Band Human Approval Gate (`PolicyGuard`).
 * Fixes v0.0.4 flaws:
 * 1. Agents CANNOT self-approve destructive tokens without the Daemon's `adminSecret` (or via `POST /admin/approve`).
 * 2. Evaluates ALL matching `denyParamRegex` fences in Pass 1 before checking or consuming any approval token in Pass 2.
 */
export class PolicyGuard {

  rules = new Map();
  pendingApprovals = new Map();
  approvedTokens = new Set();
  auditLog = [];

  constructor(adminSecret) {
    this.adminSecret = adminSecret;
  }

  setPolicyRule(rule) {
    assertSafeIdentifier(rule.ruleId, "ruleId");
    if (rule.denyParamRegex) {
      if (rule.denyParamRegex.length > 512) {
        throw new Error("UNSAFE_REGEX: denyParamRegex exceeds maximum allowed length of 512 characters.");
      }
      if (/\([^\)]*[\+\*][^\)]*\)[\+\*\{]/.test(rule.denyParamRegex)) {
        throw new Error(
          "UNSAFE_REGEX: Potential ReDoS vulnerability detected (nested quantifiers are prohibited)."
        );
      }
      try {
        new RegExp(rule.denyParamRegex, "i");
      } catch (err) {
        throw new Error(`INVALID_REGEX: Invalid regular expression syntax: ${err.message}`);
      }
    }
    this.rules.set(rule.ruleId, rule);
    return rule;
  }

  listPolicyRules() {
    return Array.from(this.rules.values());
  }

  listPendingApprovals() {
    return Array.from(this.pendingApprovals.values());
  }

  /**
   * Out-of-Band Human/GUI Approval: requires valid `adminSecret` so an unprivileged Agent
   * cannot call an MCP tool to self-approve its own destructive operations.
   */
  approvePendingTokenWithAdminSecret(
    approvalToken,
    providedAdminSecret) {
    if (providedAdminSecret !== this.adminSecret) {
      throw new Error(
        "ADMIN_AUTH_FAILED: Destructive tool approval requires the human/GUI Admin Secret via /admin/approve."
      );
    }
    const rec = this.pendingApprovals.get(approvalToken);
    if (!rec) {
      return false;
    }
    rec.approved = true;
    this.approvedTokens.add(approvalToken);
    return true;
  }

  /**
   * Out-of-Band Human/GUI Rejection: allows an admin to actively reject/dismiss a pending approval request.
   */
  rejectPendingTokenWithAdminSecret(
    approvalToken,
    providedAdminSecret,
    reason = "Operation rejected by administrator"
  ) {
    if (providedAdminSecret !== this.adminSecret) {
      throw new Error(
        "ADMIN_AUTH_FAILED: Destructive tool rejection requires the human/GUI Admin Secret via /admin/approve."
      );
    }
    const rec = this.pendingApprovals.get(approvalToken);
    if (!rec) {
      return false;
    }
    this.pendingApprovals.delete(approvalToken);
    this.approvedTokens.delete(approvalToken);
    this.recordAudit({
      callerPpid: null,
      callerCwd: null,
      serverId: "policy_guard",
      toolName: rec.targetTool,
      riskLevel: "destructive",
      decision: "blocked_admin_rejected",
      reason: `Approval token '${approvalToken}' rejected: ${reason}`,
      durationMs: 0,
      argsPreview: rec.argsPreview,
    });
    return true;
  }

  getAuditLogs(limit = 50) {
    return this.auditLog.slice(-limit);
  }

  verifyCallPermission(
    serverId,
    originalName,
    exposedName,
    args,
    callerPpid = null,
    callerCwd = null
  ) {
    const cleanArgs = { ...args };
    delete cleanArgs.__approval_token;
    const serializedArgs = JSON.stringify(cleanArgs);

    const matchingRules = [];
    for (const rule of this.rules.values()) {
      const matchesTarget =
        rule.targetTool === "*" ||
        rule.targetTool === exposedName ||
        rule.targetTool === `${serverId}.${originalName}`;
      if (matchesTarget) {
        matchingRules.push(rule);
      }
    }

    let highestRisk = "safe";
    for (const rule of matchingRules) {
      if (rule.riskLevel === "destructive") highestRisk = "destructive";
      else if (rule.riskLevel === "mutating" && highestRisk === "safe") {
        highestRisk = "mutating";
      }
    }

    // Pass 1: Evaluate ALL parameter regex fences first (never consume approval token if regex fails)
    for (const rule of matchingRules) {
      if (rule.denyParamRegex) {
        let matched = false;
        try {
          const regex = new RegExp(rule.denyParamRegex, "i");
          const testSlice =
            serializedArgs.length > 8192 ? serializedArgs.slice(0, 8192) : serializedArgs;
          matched = regex.test(testSlice);
        } catch {
          matched = false;
        }
        if (matched) {
          this.recordAudit({
            callerPpid,
            callerCwd,
            serverId,
            toolName: exposedName,
            riskLevel: highestRisk,
            decision: "blocked_regex",
            reason: `Blocked by PolicyRule '${rule.ruleId}' (matched forbidden pattern /${rule.denyParamRegex}/i)`,
            durationMs: 0,
            argsPreview: serializedArgs.slice(0, 200),
          });
          throw new Error(
            `POLICY_BLOCKED[${rule.ruleId}]: Tool '${exposedName}' arguments matched forbidden security pattern /${rule.denyParamRegex}/i.`
          );
        }
      }
    }

    // Pass 2: Evaluate Human-in-the-Loop Approval Gate
    const needsApproval = matchingRules.some(
      (r) => r.requireApproval || r.riskLevel === "destructive"
    );
    if (needsApproval) {
      const providedToken =
        typeof args.__approval_token === "string"
          ? args.__approval_token
          : undefined;

      if (providedToken && this.approvedTokens.has(providedToken)) {
        this.approvedTokens.delete(providedToken);
        this.pendingApprovals.delete(providedToken);
        delete args.__approval_token;
        return { riskLevel: highestRisk, decision: "approved_token" };
      }

      const approvalToken =
        "approve_" +
        crypto
          .createHash("sha256")
          .update(`${exposedName}::${serializedArgs}`)
          .digest("hex")
          .slice(0, 10);

      this.pendingApprovals.set(approvalToken, {
        approvalToken,
        targetTool: exposedName,
        argsPreview: serializedArgs.slice(0, 200),
        createdAt: new Date().toISOString(),
        approved: false,
      });

      this.recordAudit({
        callerPpid,
        callerCwd,
        serverId,
        toolName: exposedName,
        riskLevel: highestRisk,
        decision: "blocked_approval_required",
        reason: `Destructive tool requires human/GUI approval token '${approvalToken}'`,
        durationMs: 0,
        argsPreview: serializedArgs.slice(0, 200),
      });

      throw new Error(
        `APPROVAL_REQUIRED[${approvalToken}]: Tool '${exposedName}' is marked '${highestRisk}'. A human/admin must approve token '${approvalToken}' via POST /admin/approve before retrying with __approval_token="${approvalToken}".`
      );
    }

    return { riskLevel: highestRisk, decision: "allowed" };
  }

  sweepExpiredApprovals(ttlMs = 24 * 3600 * 1000) {
    const now = Date.now();
    for (const [token, rec] of this.pendingApprovals.entries()) {
      if (now - new Date(rec.createdAt).getTime() > ttlMs) {
        this.pendingApprovals.delete(token);
        this.approvedTokens.delete(token);
      }
    }
  }

  recordAudit(entry) {
    this.sweepExpiredApprovals();
    const full = {
      auditId: `aud_${this.auditLog.length + 1}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    this.auditLog.push(full);
    const maxAuditLogs = Number(process.env.MCP_MAX_AUDIT_LOGS) || 5000;
    if (this.auditLog.length > maxAuditLogs) {
      this.auditLog.splice(0, this.auditLog.length - maxAuditLogs);
    }
    return full;
  }
}
