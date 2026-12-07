import fs from "node:fs";
import path from "node:path";
import { createTwoFilesPatch } from "diff";
import type { ToolDefinition } from "../service.js";

export function createEditTool(): ToolDefinition {
  return {
    name: "edit",
    namespace: "builtin",
    source: "builtin",
    description:
      "Apply an exact search-and-replace patch to an existing file and return the unified diff.",
    mutatesWorkspace: true,
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "File path to edit." },
        oldString: { type: "string", description: "Exact substring to replace." },
        newString: { type: "string", description: "Replacement substring." },
        replaceAll: { type: "boolean", description: "Replace all occurrences instead of requiring uniqueness." },
      },
      required: ["path", "oldString", "newString"],
    },
    execute: async (args, ctx) => {
      const rawPath = String(args.path ?? "");
      const target = path.isAbsolute(rawPath) ? rawPath : path.resolve(ctx.workspaceDir, rawPath);
      const oldString = String(args.oldString ?? "");
      const newString = String(args.newString ?? "");
      const replaceAll = Boolean(args.replaceAll);

      const original = fs.readFileSync(target, "utf8");
      if (!original.includes(oldString)) {
        throw new Error(`oldString not found in ${target}`);
      }

      if (!replaceAll) {
        const first = original.indexOf(oldString);
        const second = original.indexOf(oldString, first + oldString.length);
        if (second !== -1) {
          throw new Error(`oldString appears multiple times in ${target}; set replaceAll=true or provide more context`);
        }
      }

      const updated = replaceAll
        ? original.split(oldString).join(newString)
        : original.replace(oldString, newString);

      fs.writeFileSync(target, updated, "utf8");
      const patch = createTwoFilesPatch(target, target, original, updated);
      return {
        path: target,
        patch,
        applied: true,
      };
    },
  };
}
