import fs from "node:fs";
import path from "node:path";
import { minimatch } from "minimatch";
import type { ToolDefinition } from "../service.js";

function walk(dir: string, root: string, out: string[], limit = 2000): void {
  if (out.length >= limit) return;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (e.name === ".git" || e.name === "node_modules" || e.name === ".opencode") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      walk(full, root, out, limit);
    } else {
      out.push(path.relative(root, full));
      if (out.length >= limit) return;
    }
  }
}

export function createGlobTool(): ToolDefinition {
  return {
    name: "glob",
    namespace: "builtin",
    source: "builtin",
    description: "Find files in the workspace matching a glob pattern.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Glob pattern (e.g. '**/*.ts')." },
        path: { type: "string", description: "Optional subdirectory." },
      },
      required: ["pattern"],
    },
    execute: async (args, ctx) => {
      const pattern = String(args.pattern ?? "**/*");
      const base =
        typeof args.path === "string" && args.path.length > 0
          ? path.isAbsolute(args.path)
            ? args.path
            : path.resolve(ctx.workspaceDir, args.path)
          : ctx.workspaceDir;

      const files: string[] = [];
      walk(base, base, files);
      const matched = files.filter((f) => minimatch(f, pattern, { dot: true }));
      return { base, count: matched.length, files: matched.slice(0, 500) };
    },
  };
}
