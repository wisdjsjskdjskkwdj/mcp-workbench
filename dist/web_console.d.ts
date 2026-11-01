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
export declare class WebConsole {
    private readonly registry;
    private readonly policyGuard;
    private readonly secretVault;
    private readonly clientBinder;
    private readonly softwareBridge;
    private readonly profileRouter?;
    constructor(registry: WorkbenchRegistry, policyGuard: PolicyGuard, secretVault: SecretVault, clientBinder: ClientAutoBinder, softwareBridge: SoftwareBridge, profileRouter?: ContextProfileRouter);
    getLanIps(): string[];
    getDashboardState(): Record<string, any>;
    renderHtmlConsole(port: number): string;
}
