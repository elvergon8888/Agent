import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import path from "node:path";
import type { SessionStore } from "./store.js";

const execFileAsync = promisify(execFile);

export class SnapshotEngine {
  private readonly snapshotRoot: string;

  constructor(private readonly workspaceDir: string) {
    this.snapshotRoot = path.join(workspaceDir, ".opencode", "snapshots");
  }

  private async git(args: string[], cwd = this.workspaceDir): Promise<{ stdout: string; stderr: string }> {
    return execFileAsync("git", args, {
      cwd,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "OpenCode",
        GIT_AUTHOR_EMAIL: "opencode@local",
        GIT_COMMITTER_NAME: "OpenCode",
        GIT_COMMITTER_EMAIL: "opencode@local",
      },
      maxBuffer: 10 * 1024 * 1024,
    });
  }

  private async ensureGitShadowRepo(): Promise<string> {
    const gitDir = path.join(this.snapshotRoot, "repo.git");
    fs.mkdirSync(this.snapshotRoot, { recursive: true });
    if (!fs.existsSync(gitDir)) {
      await this.git(["init", "--bare", gitDir]);
    }
    return gitDir;
  }

  /**
   * Captures workspace state using a temporary git worktree / shadow index
   * before a mutating tool runs, returning the commit ref.
   */
  async captureSnapshot(
    store: SessionStore,
    sessionId: string,
    toolName: string
  ): Promise<{ ref: string; seq: number } | null> {
    try {
      const gitDir = await this.ensureGitShadowRepo();
      const worktreeDir = path.join(this.snapshotRoot, "worktree");
      fs.mkdirSync(worktreeDir, { recursive: true });

      const envArgs = [`--git-dir=${gitDir}`, `--work-tree=${this.workspaceDir}`];
      await this.git([...envArgs, "add", "-A", "--", ".", ":!.opencode"]);
      const status = await this.git([...envArgs, "status", "--porcelain"]);

      let ref = "";
      if (status.stdout.trim().length > 0) {
        await this.git([
          ...envArgs,
          "commit",
          "-m",
          `snapshot:${sessionId}:${toolName}:${Date.now()}`,
          "--allow-empty",
        ]);
      }
      const head = await this.git([...envArgs, "rev-parse", "HEAD"]).catch(() => null);
      if (!head) {
        await this.git([...envArgs, "commit", "--allow-empty", "-m", "init"]);
        const initHead = await this.git([...envArgs, "rev-parse", "HEAD"]);
        ref = initHead.stdout.trim();
      } else {
        ref = head.stdout.trim();
      }

      const ev = store.appendEvent(sessionId, "snapshot.created", {
        ref,
        tool: toolName,
      });

      return { ref, seq: ev.seq };
    } catch {
      // If git is unavailable on device, fail gracefully without breaking tool execution
      return null;
    }
  }

  async revertToSeq(store: SessionStore, sessionId: string, targetSeq: number): Promise<{ reverted: boolean; ref?: string }> {
    const db = store.getDb();
    const row = db
      .prepare("SELECT ref, seq FROM snapshot WHERE session_id = ? AND seq <= ? ORDER BY seq DESC LIMIT 1")
      .get<{ ref: string; seq: number }>(sessionId, targetSeq);

    if (!row || !row.ref) {
      return { reverted: false };
    }

    const gitDir = await this.ensureGitShadowRepo();
    const envArgs = [`--git-dir=${gitDir}`, `--work-tree=${this.workspaceDir}`];
    await this.git([...envArgs, "checkout", row.ref, "--", "."]);
    store.appendEvent(sessionId, "session.updated", {
      revertedToSeq: targetSeq,
      snapshotRef: row.ref,
    });
    return { reverted: true, ref: row.ref };
  }

  async computeDiff(filePath?: string): Promise<string> {
    try {
      const gitDir = path.join(this.snapshotRoot, "repo.git");
      if (!fs.existsSync(gitDir)) return "";
      const envArgs = [`--git-dir=${gitDir}`, `--work-tree=${this.workspaceDir}`];
      const args = [...envArgs, "diff", "HEAD"];
      if (filePath) args.push("--", filePath);
      const res = await this.git(args);
      return res.stdout;
    } catch {
      return "";
    }
  }
}
