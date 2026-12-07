import fs from "node:fs";
import path from "node:path";
import type { ToolDefinition } from "../service.js";

export function createWriteTool(): ToolDefinition {
  return {
    name: "write",
    namespace: "builtin",
    source: "builtin",
    description: "Write or overwrite a file in the filesystem, creating parent directories if needed.",
    mutatesWorkspace: true,
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path (absolute or relative to workspace)." },
        content: { type: "string", description: "Complete file content to write." },
      },
      required: ["path", "content"],
    },
    execute: async (args, ctx) => {
      const rawPath = String(args.path ?? "");
      const target = path.isAbsolute(rawPath) ? rawPath : path.resolve(ctx.workspaceDir, rawPath);
      const content = String(args.content ?? "");
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, "utf8");
      return {
        path: target,
        bytesWritten: Buffer.byteLength(content, "utf8"),
      };
    },
  };
}
