import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { assertSafeIdentifier, type VaultSecretItem } from "./types.js";

/**
 * Module 10: Secret Vault & Sensitive Credential Protector (`SecretVault`).
 * Stores sensitive API keys and tokens using AES-256-GCM authenticated encryption.
 * Automatically resolves `vault://key_name` tokens in memory without writing plaintext back to `workbench.json`.
 */
export class SecretVault {
  private readonly vaultFile: string;
  private readonly keyFile: string;
  private masterKey: Buffer;
  private secrets = new Map<string, VaultSecretItem>();

  constructor(rootDir: string = process.cwd()) {
    const resolvedRoot = path.resolve(rootDir);
    this.vaultFile = path.join(resolvedRoot, ".workbench_vault.json");
    this.keyFile = path.join(resolvedRoot, ".workbench-vault.key");
    this.masterKey = this.initMasterKey();
    this.loadVault();
  }

  private initMasterKey(): Buffer {
    try {
      if (fs.existsSync(this.keyFile)) {
        const hex = fs.readFileSync(this.keyFile, "utf-8").trim();
        if (hex.length === 64) {
          return Buffer.from(hex, "hex");
        }
      }
    } catch {}

    const freshKey = crypto.randomBytes(32);
    try {
      fs.writeFileSync(this.keyFile, freshKey.toString("hex"), {
        encoding: "utf-8",
        mode: 0o600,
      });
    } catch {}
    return freshKey;
  }

  private loadVault(): void {
    if (!fs.existsSync(this.vaultFile)) return;
    try {
      const raw = fs.readFileSync(this.vaultFile, "utf-8");
      const list = JSON.parse(raw) as VaultSecretItem[];
      for (const item of list) {
        if (item.key) this.secrets.set(item.key, item);
      }
    } catch {
      // ignore
    }
  }

  private saveVault(): void {
    const list = Array.from(this.secrets.values());
    const tmp = `${this.vaultFile}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), "utf-8");
    fs.renameSync(tmp, this.vaultFile);
  }

  public setSecret(key: string, plaintext: string, description?: string): void {
    assertSafeIdentifier(key, "vaultKey");
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.masterKey, iv);
    let ciphertext = cipher.update(plaintext, "utf-8", "hex");
    ciphertext += cipher.final("hex");
    const tag = cipher.getAuthTag().toString("hex");

    const now = new Date().toISOString();
    const existing = this.secrets.get(key);
    const item: VaultSecretItem = {
      key,
      ciphertext,
      iv: iv.toString("hex"),
      tag,
      description: description ?? existing?.description,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };

    this.secrets.set(key, item);
    this.saveVault();
  }

  public getSecret(key: string): string | undefined {
    assertSafeIdentifier(key, "vaultKey");
    const item = this.secrets.get(key);
    if (!item) return undefined;

    try {
      const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        this.masterKey,
        Buffer.from(item.iv, "hex")
      );
      decipher.setAuthTag(Buffer.from(item.tag, "hex"));
      let plaintext = decipher.update(item.ciphertext, "hex", "utf-8");
      plaintext += decipher.final("utf-8");
      return plaintext;
    } catch (err: any) {
      throw new Error(`VAULT_DECRYPT_FAILED: Failed to decrypt secret '${key}': ${err.message}`);
    }
  }

  public deleteSecret(key: string): boolean {
    assertSafeIdentifier(key, "vaultKey");
    if (!this.secrets.has(key)) return false;
    this.secrets.delete(key);
    this.saveVault();
    return true;
  }

  public listSecretKeys(): string[] {
    return Array.from(this.secrets.keys());
  }

  public listSecretsMetadata(): Array<{
    key: string;
    description?: string;
    createdAt: string;
    updatedAt: string;
  }> {
    return Array.from(this.secrets.values()).map((s) => ({
      key: s.key,
      description: s.description,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
    }));
  }

  public resolveVaultString(value: string): string {
    if (typeof value !== "string" || !value.startsWith("vault://")) {
      return value;
    }
    const secretKey = value.slice("vault://".length).trim();
    const resolved = this.getSecret(secretKey);
    if (resolved === undefined) {
      throw new Error(`VAULT_SECRET_NOT_FOUND: Secret key '${secretKey}' was not found in vault.`);
    }
    return resolved;
  }

  public resolveEnvSecrets(env: Record<string, string>): Record<string, string> {
    const resolved: Record<string, string> = {};
    for (const [k, v] of Object.entries(env)) {
      resolved[k] = this.resolveVaultString(v);
    }
    return resolved;
  }
}
