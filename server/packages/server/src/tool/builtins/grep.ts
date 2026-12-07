import fs from "node:fs";
import path from "node:path";
import type { ToolDefinition } from "../service.js";

function collectFiles(dir: string, out: string[], limit = 1500): void {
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
    if (e.isDirectory()) collectFiles(full, out, limit);
    else out.push(full);
    if (out.length >= limit) return;
  }
}

export function createGrepTool(): ToolDefinition {
  return {
    name: "grep",
    namespace: "builtin",
    source: "builtin",
    description: "Search file contents in the workspace using a regular expression.",
    parameters: {
      type: "object",
      properties: {
        pattern: { type: "string", description: "Regex pattern to search for." },
        path: { type: "string", description: "Optional directory or file path." },
      },
      required: ["pattern"],
    },
    execute: async (args, ctx) => {
      const pattern = String(args.pattern ?? "");
      const regex = new RegExp(pattern);
      const target =
        typeof args.path === "string" && args.path.length > 0
          ? path.isAbsolute(args.path)
            ? args.path
            : path.resolve(ctx.workspaceDir, args.path)
          : ctx.workspaceDir;

      const files: string[] = [];
      if (fs.existsSync(target) && fs.statSync(target).isFile()) {
        files.push(target);
      } else {
        collectFiles(target, files);
      }

      const matches: Array<{ file: string; line: number; text: string }> = [];
      for (const file of files) {
        if (matches.length >= 200) break;
        let content: string;
        try {
          const stat = fs.statSync(file);
          if (stat.size > 1024 * 1024) continue;
          content = fs.readFileSync(file, "utf8");
        } catch {
          continue;
        }
        const lines = content.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (regex.test(lines[i])) {
            matches.push({
              file: path.relative(ctx.workspaceDir, file),
              line: i + 1,
              text: lines[i].slice(0, 300),
            });
            if (matches.length >= 200) break;
          }
        }
      }
      return { count: matches.length, matches };
    },
  };
}
