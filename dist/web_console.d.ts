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
    /**
     * Minimalist Black & White 403 Forbidden page returned to external devices
     * when LAN remote access switch is turned OFF on the host.
     */
    renderForbiddenHtml(): string;
    renderHtmlConsole(port: number): string;
}
