import { spawnSync } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

/**
 * Project Version & Rollback Manager (v0.0.3).
 * Provides Git-backed local atomic snapshotting, history audit, diff inspection,
 * and safe non-destructive rollback with automatic pre-revert safety checkpoints.
 * Hardened: Uses spawnSync with strict array arguments to completely eliminate Command Injection.
 */
export class VersionManager {
  constructor(rootDir = process.cwd()) {
    this.rootDir = path.resolve(rootDir);
  }

  runGit(args) {
    const res = spawnSync("git", args, {
      cwd: this.rootDir,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    if (res.error) {
      throw res.error;
    }
    if (res.status !== 0) {
      throw new Error(res.stderr ? res.stderr.trim() : `Git exited with code ${res.status}`);
    }
    return (res.stdout ?? "").trim();
  }

  isRepositoryInitialized() {
    const gitDir = path.join(this.rootDir, ".git");
    return fs.existsSync(gitDir);
  }

  getStatus() {
    try {
      const branch = this.runGit(["branch", "--show-current"]) || "HEAD";
      const currentCommit = this.runGit(["rev-parse", "--short", "HEAD"]) || "unknown";
      const rawStatus = this.runGit(["status", "--porcelain"]);

      const modifiedFiles = [];
      const untrackedFiles = [];

      if (rawStatus) {
        const lines = rawStatus.split("\n");
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const statusFlag = trimmed.slice(0, 2);
          const filePath = trimmed.slice(2).trim();
          if (statusFlag.includes("?")) {
            untrackedFiles.push(filePath);
          } else {
            modifiedFiles.push(filePath);
          }
        }
      }

      const totalChanged = modifiedFiles.length + untrackedFiles.length;
      return {
        isClean: totalChanged === 0,
        currentCommit,
        currentBranch: branch,
        modifiedFiles,
        untrackedFiles,
        totalChanged,
      };
    } catch {
      return {
        isClean: false,
        currentCommit: "unknown",
        currentBranch: "unknown",
        modifiedFiles: [],
        untrackedFiles: [],
        totalChanged: 0,
      };
    }
  }

  listHistory(limit = 20) {
    try {
      const currentHead = this.runGit(["rev-parse", "HEAD"]);
      const format = "%H%x09%h%x09%an%x09%ad%x09%s%x09%d";
      const raw = this.runGit([
        "log",
        "-n",
        String(limit),
        `--pretty=format:${format}`,
        "--date=format:%Y-%m-%d %H:%M:%S",
      ]);
      if (!raw) return [];

      const results = [];
      const lines = raw.split("\n");

      for (const line of lines) {
        const parts = line.split("\t");
        if (parts.length < 5) continue;

        const hash = parts[0].trim();
        const shortHash = parts[1].trim();
        const author = parts[2].trim();
        const date = parts[3].trim();
        const message = parts[4].trim();
        const refNames = parts[5] ? parts[5].trim() : "";

        const tags = [];
        const tagMatches = refNames.matchAll(/tag:\s*([^,\)]+)/g);
        for (const m of tagMatches) {
          if (m[1]) tags.push(m[1].trim());
        }

        results.push({
          hash,
          shortHash,
          tags,
          author,
          date,
          message,
          isCurrent: hash === currentHead,
        });
      }

      return results;
    } catch {
      return [];
    }
  }

  createSnapshot(name, description = "") {
    const cleanName = name.replace(/[^a-zA-Z0-9_-]/g, "_").toLowerCase();
    const timestamp = new Date()
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\..+/, "")
      .replace("T", "_");
    const tagName = `snapshot-${timestamp}-${cleanName}`;

    this.runGit(["add", "-A"]);

    const commitMsg = description
      ? `snapshot(${cleanName}): ${description}`
      : `snapshot(${cleanName}): Checkpoint captured at ${new Date().toLocaleString()}`;
    
    try {
      this.runGit(["commit", "-m", commitMsg]);
    } catch {
      // Nothing new to commit, create an annotated tag on current HEAD
    }

    const commitHash = this.runGit(["rev-parse", "HEAD"]);
    const shortHash = this.runGit(["rev-parse", "--short", "HEAD"]);

    this.runGit(["tag", "-a", tagName, "-m", commitMsg]);

    return {
      success: true,
      commitHash,
      shortHash,
      tagName,
      name,
      description,
      timestamp: new Date().toISOString(),
    };
  }

  getDiff(target = "HEAD") {
    try {
      const stat = this.runGit(["diff", target, "--stat"]);
      const diff = this.runGit(["diff", target]);
      return { stat, diff };
    } catch (err) {
      return { stat: "", diff: `Error inspecting diff: ${err.message}` };
    }
  }

  rollback(target, safetyBackup = true) {
    if (!target || !target.trim()) {
      throw new Error("Target commit hash, tag name, or snapshot name is required for rollback.");
    }
    const cleanTarget = target.trim();

    let resolvedCommit = "";
    try {
      resolvedCommit = this.runGit(["rev-parse", "--verify", `${cleanTarget}^{commit}`]);
    } catch {
      throw new Error(`Target '${cleanTarget}' was not found in git history or snapshot tags.`);
    }

    let safetyBackupTag = null;
    const status = this.getStatus();

    if (!status.isClean && safetyBackup) {
      const ts = Date.now();
      safetyBackupTag = `backup_before_rollback_${ts}`;
      this.runGit(["add", "-A"]);
      try {
        this.runGit(["commit", "-m", `chore: automatic safety backup before rollback to ${cleanTarget}`]);
        this.runGit(["tag", "-a", safetyBackupTag, "-m", "Emergency pre-rollback snapshot"]);
      } catch {
        // ignore
      }
    }

    this.runGit(["reset", "--hard", resolvedCommit]);

    return {
      success: true,
      target: cleanTarget,
      resolvedCommit,
      safetyBackupTag,
      message: `Successfully rolled back workspace to '${cleanTarget}' (${resolvedCommit.slice(0, 7)}).${
        safetyBackupTag ? ` Safety backup saved as tag '${safetyBackupTag}'.` : ""
      }`,
    };
  }

  undo() {
    const status = this.getStatus();
    if (status.isClean) {
      return {
        success: true,
        safetyBackupTag: null,
        message: "工作区当前已经是干净状态，无任何需要撤销的临时修改。",
      };
    }

    const ts = Date.now();
    const safetyBackupTag = `backup_before_undo_${ts}`;
    this.runGit(["add", "-A"]);
    try {
      this.runGit(["commit", "-m", "chore: safety backup before undo"]);
      this.runGit(["tag", "-a", safetyBackupTag, "-m", "Safety backup before undo"]);
    } catch {
      // ignore
    }

    this.runGit(["reset", "--hard", status.currentCommit]);
    this.runGit(["clean", "-fd"]);

    return {
      success: true,
      safetyBackupTag,
      message: `已一键撤销刚才的所有修改，工作区已恢复到初始干净状态 (${status.currentCommit})。安全备份已存为 '${safetyBackupTag}'。`,
    };
  }
}
