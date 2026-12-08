import crypto from "node:crypto";
import { minimatch } from "minimatch";
import type { OpenCodeConfig } from "../config/schema.js";
import type { EventBus } from "../event-bus/bus.js";
import type { PluginManager } from "../plugin/loader.js";

export type PermissionOutcome =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: string };

interface PendingWaiter {
  sessionId: string;
  tool: string;
  resolve: (decision: "allow" | "deny", remember: boolean) => void;
}

export class PermissionInterceptor {
  private readonly pending = new Map<string, PendingWaiter>();
  private readonly sessionMemory = new Map<string, Map<string, "allow" | "deny">>();

  constructor(
    private readonly getConfig: () => OpenCodeConfig,
    private readonly bus: EventBus,
    private readonly plugins: PluginManager
  ) {}

  evaluatePolicy(
    sessionId: string,
    tool: string,
    args: Record<string, unknown>,
    agentOverrides?: Record<string, "allow" | "ask" | "deny">
  ): "allow" | "ask" | "deny" {
    // 1. Check session-remembered decision first
    const remembered = this.sessionMemory.get(sessionId)?.get(this.memoryKey(tool, args));
    if (remembered) return remembered;

    // 2. Check agent-specific policy (e.g., plan agent denies edits)
    if (agentOverrides && agentOverrides[tool]) {
      return agentOverrides[tool];
    }

    // 3. Check opencode.json permission map
    const policyMap = this.getConfig().permission;
    const rule = policyMap[tool] ?? policyMap[this.stripNamespace(tool)];

    if (!rule) return "ask";
    if (typeof rule === "string") return rule;

    // La regla más específica gana; en empate, se conserva la última declarada.
    if (tool === "bash" || tool.endsWith("_bash")) {
      const cmd = String(args.command ?? "").trim();
      let matched: "allow" | "ask" | "deny" | undefined;
      let bestSpecificity = -1;
      for (const [pattern, effect] of Object.entries(rule)) {
        if (!minimatch(cmd, pattern, { nocase: false, dot: true })) continue;
        const specificity = pattern === cmd
          ? Number.MAX_SAFE_INTEGER
          : pattern.replace(/[*?]/g, "").length;
        if (specificity >= bestSpecificity) {
          matched = effect;
          bestSpecificity = specificity;
        }
      }
      return matched ?? "ask";
    }

    return rule["*"] ?? "ask";
  }

  async check(
    sessionId: string,
    tool: string,
    args: Record<string, unknown>,
    agentOverrides?: Record<string, "allow" | "ask" | "deny">
  ): Promise<PermissionOutcome> {
    let policy = this.evaluatePolicy(sessionId, tool, args, agentOverrides);

    // Allow plugins to inspect or override permission.ask
    const permissionId = crypto.randomUUID();
    const hookRes = await this.plugins.runHook(
      "permission.ask",
      { permissionId, sessionId, tool, args },
      sessionId
    );
    if (hookRes?.decision) {
      policy = hookRes.decision;
    }

    if (policy === "allow") {
      return { allowed: true };
    }

    if (policy === "deny") {
      return {
        allowed: false,
        reason: `Permission denied by policy for tool '${tool}'.`,
      };
    }

    // Policy is "ask": emit permission.ask over SSE and await UI response
    await this.bus.publish(sessionId, "permission.ask", {
      permissionId,
      tool,
      args,
    });

    const { decision, remember } = await new Promise<{ decision: "allow" | "deny"; remember: boolean }>(
      (resolve) => {
        this.pending.set(permissionId, {
          sessionId,
          tool,
          resolve: (dec, rem) => resolve({ decision: dec, remember: rem }),
        });
      }
    );

    if (remember) {
      let map = this.sessionMemory.get(sessionId);
      if (!map) {
        map = new Map();
        this.sessionMemory.set(sessionId, map);
      }
      map.set(this.memoryKey(tool, args), decision);
    }

    await this.bus.publish(sessionId, "permission.decided", {
      permissionId,
      tool,
      decision,
      rememberForSession: remember,
    });

    await this.plugins.runHook(
      "permission.decided",
      { permissionId, sessionId, tool, decision, rememberForSession: remember },
      sessionId
    );

    if (decision === "allow") {
      return { allowed: true };
    }

    // Propagate to LLM as typed defect, NOT an exception
    return {
      allowed: false,
      reason: `User denied permission for '${tool}' with args ${JSON.stringify(args)}.`,
    };
  }

  resolve(permissionId: string, decision: "allow" | "deny", rememberForSession = false): boolean {
    const waiter = this.pending.get(permissionId);
    if (!waiter) return false;
    this.pending.delete(permissionId);
    waiter.resolve(decision, rememberForSession);
    return true;
  }

  private stripNamespace(tool: string): string {
    const idx = tool.indexOf("_");
    return idx > 0 ? tool.slice(idx + 1) : tool;
  }

  private memoryKey(tool: string, _args: Record<string, unknown>): string {
    return tool;
  }
}
