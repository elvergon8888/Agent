import crypto from "node:crypto";
import type { EventBus } from "../../event-bus/bus.js";
import type { SessionStore } from "../../session/store.js";
import type { ToolDefinition } from "../service.js";

export function createTodoTool(store: SessionStore, bus: EventBus): ToolDefinition {
  return {
    name: "todo",
    namespace: "builtin",
    source: "builtin",
    description: "Read or update the structured todo plan for the current session.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "set"], description: "Operation to perform." },
        todos: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              content: { type: "string" },
              status: { type: "string", enum: ["pending", "in_progress", "completed", "cancelled"] },
              priority: { type: "string", enum: ["low", "medium", "high"] },
            },
            required: ["content", "status"],
          },
        },
      },
      required: ["action"],
    },
    execute: async (args, ctx) => {
      const action = String(args.action ?? "list");
      if (action === "list") {
        const state = store.getSessionState(ctx.sessionId);
        return { todos: state.todos };
      }

      const rawTodos = Array.isArray(args.todos) ? args.todos : [];
      const normalized = rawTodos.map((t: Record<string, unknown>) => ({
        id: typeof t.id === "string" && t.id.length > 0 ? t.id : crypto.randomUUID(),
        content: String(t.content ?? ""),
        status: String(t.status ?? "pending"),
        priority: String(t.priority ?? "medium"),
        createdAt: Date.now(),
      }));

      await bus.publish(ctx.sessionId, "todo.updated", { todos: normalized });
      return { updated: true, count: normalized.length, todos: normalized };
    },
  };
}
