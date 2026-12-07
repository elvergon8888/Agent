import type { OpenCodeConfig } from "../config/schema.js";
import type { EventBus } from "../event-bus/bus.js";
import type { PluginManager } from "../plugin/loader.js";
import type { PermissionInterceptor } from "../permission/interceptor.js";
import type { SnapshotEngine } from "../session/snapshot.js";
import type { LspClientManager, LspDiagnostic } from "../lsp/client.js";

export interface ToolExecutionContext {
  readonly sessionId: string;
  readonly callId: string;
  readonly messageId: string;
  readonly workspaceDir: string;
  readonly agentName: string;
  readonly agentPermissions?: Record<string, "allow" | "ask" | "deny">;
  readonly spawnSubagent?: (agent: string, prompt: string) => Promise<string>;
}

export interface ToolExecutionOutcome {
  readonly output: unknown;
  readonly isError: boolean;
  readonly denied?: boolean;
  readonly stderr?: string;
  readonly diff?: string;
  readonly diagnostics?: LspDiagnostic[];
  readonly touchedFile?: string;
}

export interface ToolDefinition {
  readonly name: string;
  readonly namespace: string;
  readonly source: "builtin" | "mcp" | "plugin";
  readonly description: string;
  readonly parameters: Record<string, unknown>;
  readonly mutatesWorkspace?: boolean;
  readonly execute: (
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ) => Promise<unknown>;
}

export type ToolTransformFn = (tool: ToolDefinition) => ToolDefinition;

export class ToolService {
  private readonly registry = new Map<string, ToolDefinition>();
  private readonly transforms: ToolTransformFn[] = [];

  constructor(
    readonly workspaceDir: string,
    private readonly getConfig: () => OpenCodeConfig,
    private readonly bus: EventBus,
    private readonly plugins: PluginManager,
    private readonly permissions: PermissionInterceptor,
    private readonly snapshots: SnapshotEngine,
    private readonly lsp: LspClientManager
  ) {}

  register(tool: ToolDefinition): void {
    const key = this.resolveKey(tool.namespace, tool.name);
    this.registry.set(key, tool);
  }

  transform(fn: ToolTransformFn): void {
    this.transforms.push(fn);
    for (const [k, t] of this.registry.entries()) {
      this.registry.set(k, fn(t));
    }
  }

  private resolveKey(namespace: string, name: string): string {
    if (namespace === "builtin" || !this.getConfig().codeMode) {
      return name;
    }
    return `${namespace}_${name}`;
  }

  lookup(name: string): ToolDefinition | undefined {
    const direct = this.registry.get(name);
    if (direct) return direct;
    // CodeMode fallback lookup (<namespace>_<tool> vs bare <tool>)
    if (this.getConfig().codeMode && name.startsWith("builtin_")) {
      return this.registry.get(name.slice("builtin_".length));
    }
    for (const t of this.registry.values()) {
      if (`${t.namespace}_${t.name}` === name || t.name === name) {
        return t;
      }
    }
    return undefined;
  }

  async listTools(): Promise<
    Array<{
      name: string;
      namespace: string;
      description: string;
      parameters: Record<string, unknown>;
      source: "builtin" | "mcp" | "plugin";
    }>
  > {
    const codeMode = this.getConfig().codeMode;
    const out = [];
    for (const t of this.registry.values()) {
      const exposedName =
        codeMode && t.namespace !== "builtin" ? `${t.namespace}_${t.name}` : t.name;
      const transformed = await this.plugins.runHook("tool.definition.transform", {
        name: exposedName,
        description: t.description,
        parameters: t.parameters,
      });
      out.push({
        name: transformed?.name ?? exposedName,
        namespace: t.namespace,
        description: transformed?.description ?? t.description,
        parameters: transformed?.parameters ?? t.parameters,
        source: t.source,
      });
    }
    return out;
  }

  async execute(
    toolName: string,
    rawArgs: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<ToolExecutionOutcome> {
    const tool = this.lookup(toolName);
    if (!tool) {
      return {
        output: { error: `Unknown tool: ${toolName}` },
        isError: true,
      };
    }

    let args = rawArgs;
    let effectiveTool = tool;

    // 1. Plugin hook: tool.execute.before
    const before = await this.plugins.runHook(
      "tool.execute.before",
      {
        sessionId: ctx.sessionId,
        callId: ctx.callId,
        tool: tool.name,
        args,
      },
      ctx.sessionId
    );

    if (before) {
      if (before.action === "block") {
        const deniedRes = { error: `Blocked by plugin: ${before.reason}` };
        await this.bus.publish(ctx.sessionId, "tool.call.started", {
          messageId: ctx.messageId,
          callId: ctx.callId,
          tool: tool.name,
          args,
        });
        await this.bus.publish(ctx.sessionId, "tool.call.finished", {
          messageId: ctx.messageId,
          callId: ctx.callId,
          tool: tool.name,
          result: deniedRes,
          isError: true,
          denied: true,
        });
        return { output: deniedRes, isError: true, denied: true };
      }
      if (before.action === "replace") {
        return { output: before.output, isError: false };
      }
      if (before.action === "continue") {
        if (before.args) args = before.args;
        if (before.overrideTool) {
          effectiveTool = this.lookup(before.overrideTool) ?? effectiveTool;
        }
      }
    }

    // 2. Native Permission Interceptor
    const perm = await this.permissions.check(
      ctx.sessionId,
      effectiveTool.name,
      args,
      ctx.agentPermissions
    );

    if (!perm.allowed) {
      const deniedOutput = { error: perm.reason, denied: true };
      await this.bus.publish(ctx.sessionId, "tool.call.started", {
        messageId: ctx.messageId,
        callId: ctx.callId,
        tool: effectiveTool.name,
        args,
      });
      await this.bus.publish(ctx.sessionId, "tool.call.finished", {
        messageId: ctx.messageId,
        callId: ctx.callId,
        tool: effectiveTool.name,
        result: deniedOutput,
        isError: true,
        denied: true,
      });
      return { output: deniedOutput, isError: true, denied: true };
    }

    await this.bus.publish(ctx.sessionId, "tool.call.started", {
      messageId: ctx.messageId,
      callId: ctx.callId,
      tool: effectiveTool.name,
      args,
    });

    // 3. Git snapshot before mutating tools
    if (effectiveTool.mutatesWorkspace) {
      const snapHook = await this.plugins.runHook(
        "snapshot.before",
        { sessionId: ctx.sessionId, seq: 0, tool: effectiveTool.name },
        ctx.sessionId
      );
      if (!snapHook?.skip) {
        const snap = await this.snapshots.captureSnapshot(
          // EventBus holds the store, snapshot creates event directly via store
          (this.bus as unknown as { store: import("../session/store.js").SessionStore }).store,
          ctx.sessionId,
          effectiveTool.name
        );
        if (snap) {
          await this.plugins.runHook(
            "snapshot.after",
            { sessionId: ctx.sessionId, seq: snap.seq, ref: snap.ref, tool: effectiveTool.name },
            ctx.sessionId
          );
        }
      }
    }

    // 4. Execute tool
    const startedAt = Date.now();
    let result: unknown;
    let isError = false;
    try {
      result = await effectiveTool.execute(args, ctx);
    } catch (err) {
      isError = true;
      result = {
        error: err instanceof Error ? err.message : String(err),
      };
    }
    const durationMs = Date.now() - startedAt;

    // 5. Deterministic feedback: LSP diagnostics + stderr + diff
    let diagnostics: LspDiagnostic[] | undefined;
    let diff: string | undefined;
    let stderr: string | undefined;
    let touchedFile: string | undefined;

    if (typeof args.path === "string" && effectiveTool.mutatesWorkspace && !isError) {
      touchedFile = args.path;
      diagnostics = await this.lsp.notifyFileChanged(args.path);
      diff = await this.snapshots.computeDiff(args.path);
    }
    if (result && typeof result === "object" && "stderr" in result && typeof (result as { stderr: unknown }).stderr === "string") {
      stderr = (result as { stderr: string }).stderr;
    }

    // 6. Plugin hook: tool.execute.after
    const after = await this.plugins.runHook(
      "tool.execute.after",
      {
        sessionId: ctx.sessionId,
        callId: ctx.callId,
        tool: effectiveTool.name,
        args,
        result,
        durationMs,
        isError,
      },
      ctx.sessionId
    );
    if (after?.result !== undefined) {
      result = after.result;
    }

    await this.bus.publish(ctx.sessionId, "tool.call.finished", {
      messageId: ctx.messageId,
      callId: ctx.callId,
      tool: effectiveTool.name,
      result,
      isError,
      diff,
      filePath: touchedFile,
      diagnostics,
    });

    return {
      output: result,
      isError,
      stderr,
      diff,
      diagnostics,
      touchedFile,
    };
  }
}
