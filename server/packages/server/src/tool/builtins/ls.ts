import fs from "node:fs";
import path from "node:path";
import type { ToolDefinition } from "../service.js";

export function createLsTool(): ToolDefinition {
  return {
    name: "ls",
    namespace: "builtin",
    source: "builtin",
    description: "List files and directories at a given path.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Directory path (defaults to workspace)." },
      },
    },
    execute: async (args, ctx) => {
      const rawPath = typeof args.path === "string" && args.path.length > 0 ? args.path : ".";
      const target = path.isAbsolute(rawPath) ? rawPath : path.resolve(ctx.workspaceDir, rawPath);
      const entries = fs.readdirSync(target, { withFileTypes: true }).map((e) => ({
        name: e.name,
        type: e.isDirectory() ? "directory" : e.isSymbolicLink() ? "symlink" : "file",
      }));
      return { path: target, entries };
    },
  };
}
