


import { assertSafeIdentifier } from "./types.js";

/**
 * Module 2 (v0.0.5): Multi-Dimensional Context Profile Router (`ContextProfileRouter`).
 * Fixes v0.0.4 isolation leak by enforcing Profile boundaries across:
 * 1. Top-level `tools/list`
 * 2. Cold tool search (`studio__tool__search`)
 * 3. Direct & meta tool execution (`tools/call` and `studio__tool__invoke`)
 */
export class ContextProfileRouter {

  profiles = new Map();
  cwdBindings = new Map();
  activeDefaultProfile = "default";

  constructor(registry) {
    this.registry = registry;
    this.profiles.set("default", {
      profileId: "default",
      description: "Default global profile exposing all high-frequency tools",
      allowedServers: ["*"],
    });
  }

  upsertProfile(rule) {
    assertSafeIdentifier(rule.profileId, "profileId");
    this.profiles.set(rule.profileId, rule);
    if (rule.matchWorkspaceSubstr) {
      this.cwdBindings.set(rule.matchWorkspaceSubstr, rule.profileId);
    }
    return rule;
  }

  listProfiles() {
    return Array.from(this.profiles.values());
  }

  resolveProfileForContext(
    callerCwd,
    callerClientName) {
    if (callerCwd) {
      const normCwd = callerCwd.replace(/\\/g, "/").toLowerCase();
      for (const [substr, profId] of this.cwdBindings.entries()) {
        const normSubstr = substr.replace(/\\/g, "/").toLowerCase();
        if (normCwd.includes(normSubstr) && this.profiles.has(profId)) {
          return this.profiles.get(profId);
        }
      }
    }
    if (callerClientName) {
      for (const rule of this.profiles.values()) {
        if (
          rule.matchClientKeyword &&
          callerClientName
            .toLowerCase()
            .includes(rule.matchClientKeyword.toLowerCase())
        ) {
          return rule;
        }
      }
    }
    return (
      this.profiles.get(this.activeDefaultProfile) ??
      (this.profiles.get("default"))
    );
  }

  isServerAllowedForContext(
    serverId,
    callerCwd,
    callerClientName) {
    const profile = this.resolveProfileForContext(callerCwd, callerClientName);
    const allowed =
      profile.allowedServers.includes("*") ||
      profile.allowedServers.includes(serverId);
    return { allowed, profileId: profile.profileId };
  }

  filterToolsForContext(
    callerCwd,
    callerClientName) {
    const profile = this.resolveProfileForContext(callerCwd, callerClientName);
    const allTopLevel = this.registry.getTopLevelExposedTools();
    const allowAll = profile.allowedServers.includes("*");
    const allowedSet = new Set(profile.allowedServers);

    const filtered = allTopLevel.filter(
      (t) => allowAll || allowedSet.has(t.serverId)
    );
    return {
      profileId: profile.profileId,
      tools: filtered,
    };
  }
}
