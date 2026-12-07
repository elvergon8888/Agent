import { spawn } from "node:child_process";
import fs from "node:fs";
import type { ToolDefinition } from "../service.js";

function resolveShell(configuredShell?: string): string {
  const candidates = [
    configuredShell,
    process.env.OPENCODE_BASH_PATH,
    "/system/bin/sh",
    "/bin/bash",
    "/bin/sh",
  ].filter((v): v is string => Boolean(v));

  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      // continue
    }
  }
  return "/system/bin/sh";
}

export function createBashTool(getShell: () => string | undefined): ToolDefinition {
  return {
    name: "bash",
    namespace: "builtin",
    source: "builtin",
    description:
      "Execute a shell command in the workspace using the packaged bash binary (falling back to /system/bin/sh). Returns stdout, stderr, and exitCode.",
    mutatesWorkspace: true,
    parameters: {
      type: "object",
      properties: {
        command: { type: "string", description: "The shell command to execute." },
        workdir: { type: "string", description: "Optional working directory relative to workspace." },
        timeoutMs: { type: "number", description: "Timeout in milliseconds (default 120000)." },
      },
      required: ["command"],
    },
    execute: async (args, ctx) => {
      const command = String(args.command ?? "");
      const cwd = typeof args.workdir === "string" ? args.workdir : ctx.workspaceDir;
      const timeoutMs = typeof args.timeoutMs === "number" ? args.timeoutMs : 120_000;
      const shell = resolveShell(getShell());

      return new Promise((resolve) => {
        const proc = spawn(shell, ["-c", command], {
          cwd,
          env: {
            ...process.env,
            OPENCODE_SESSION_ID: ctx.sessionId,
            OPENCODE_WORKSPACE: ctx.workspaceDir,
          },
          stdio: ["ignore", "pipe", "pipe"],
        });

        let stdout = "";
        let stderr = "";
        let timedOut = false;

        const timer = setTimeout(() => {
          timedOut = true;
          proc.kill("SIGKILL");
        }, timeoutMs);

        proc.stdout.on("data", (d: Buffer) => {
          stdout += d.toString("utf8");
        });
        proc.stderr.on("data", (d: Buffer) => {
          stderr += d.toString("utf8");
        });

        proc.on("close", (code) => {
          clearTimeout(timer);
          resolve({
            stdout: stdout.slice(0, 64_000),
            stderr: stderr.slice(0, 32_000),
            exitCode: code ?? (timedOut ? 137 : 1),
            timedOut,
            shell,
          });
        });

        proc.on("error", (err) => {
          clearTimeout(timer);
          resolve({
            stdout,
            stderr: `${stderr}\n${err.message}`.trim(),
            exitCode: 1,
            timedOut: false,
            shell,
          });
        });
      });
    },
  };
}
