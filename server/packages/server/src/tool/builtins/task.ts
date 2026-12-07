import type { ToolDefinition } from "../service.js";

export function createTaskTool(): ToolDefinition {
  return {
    name: "task",
    namespace: "builtin",
    source: "builtin",
    description:
      "Spawn a subagent (e.g. 'general' or 'plan') to execute a focused subtask with structured concurrency.",
    parameters: {
      type: "object",
      properties: {
        agent: { type: "string", description: "Subagent name (default 'general')." },
        prompt: { type: "string", description: "Self-contained instructions for the subagent." },
      },
      required: ["prompt"],
    },
    execute: async (args, ctx) => {
      const agent = typeof args.agent === "string" && args.agent.length > 0 ? args.agent : "general";
      const prompt = String(args.prompt ?? "");
      if (!ctx.spawnSubagent) {
        throw new Error("Subagent execution is not available in this context.");
      }
      const output = await ctx.spawnSubagent(agent, prompt);
      return { agent, output };
    },
  };
}
