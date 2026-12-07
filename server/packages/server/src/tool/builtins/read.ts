import fs from "node:fs";
import path from "node:path";
import type { ToolDefinition } from "../service.js";

export function createReadTool(): ToolDefinition {
  return {
    name: "read",
    namespace: "builtin",
    source: "builtin",
    description: "Read a file from the filesystem with optional line offset and limit.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path (absolute or relative to workspace)." },
        offset: { type: "number", description: "1-based starting line number." },
        limit: { type: "number", description: "Maximum number of lines to return." },
      },
      required: ["path"],
    },
    execute: async (args, ctx) => {
      const rawPath = String(args.path ?? "");
      const target = path.isAbsolute(rawPath) ? rawPath : path.resolve(ctx.workspaceDir, rawPath);
      const content = fs.readFileSync(target, "utf8");
      const lines = content.split("\n");
      const offset = Math.max(1, Number(args.offset ?? 1));
      const limit = Number(args.limit ?? 500);
      const slice = lines.slice(offset - 1, offset - 1 + limit);
      const numbered = slice.map((l, idx) => `${offset + idx}: ${l}`).join("\n");
      return {
        path: target,
        totalLines: lines.length,
        startLine: offset,
        endLine: offset + slice.length - 1,
        content: numbered,
      };
    },
  };
}
