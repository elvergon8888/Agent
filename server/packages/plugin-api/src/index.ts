import type { Effect } from "effect";

export type PermissionDecision = "allow" | "ask" | "deny";

export interface PluginContext {
  readonly sessionId?: string;
  readonly workspaceDir: string;
  readonly agentName?: string;
  readonly emitEvent: (type: string, data: Record<string, unknown>) => Promise<void>;
  readonly getConfig: () => Record<string, unknown>;
}

export interface ToolExecuteBeforeInput {
  readonly sessionId: string;
  readonly callId: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
}

export type ToolExecuteBeforeResult =
  | { readonly action: "continue"; readonly args?: Record<string, unknown>; readonly overrideTool?: string }
  | { readonly action: "block"; readonly reason: string }
  | { readonly action: "replace"; readonly output: unknown };

export interface ToolExecuteAfterInput {
  readonly sessionId: string;
  readonly callId: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly result: unknown;
  readonly durationMs: number;
  readonly isError: boolean;
}

export interface ToolExecuteAfterResult {
  readonly result?: unknown;
  readonly appendFeedback?: string;
}

export interface ToolDefinitionTransformInput {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

export interface SessionLifecycleInput {
  readonly sessionId: string;
  readonly parentId?: string | null;
  readonly title?: string;
}

export interface SessionForkInput {
  readonly sourceSessionId: string;
  readonly targetSessionId: string;
  readonly atSeq: number;
}

export interface MessageCreatedInput {
  readonly sessionId: string;
  readonly messageId: string;
  readonly role: "user" | "assistant" | "system" | "tool";
  readonly content?: string;
}

export interface MessagePartUpdatedInput {
  readonly sessionId: string;
  readonly messageId: string;
  readonly partId: string;
  readonly type: string;
  readonly delta?: string;
  readonly data: Record<string, unknown>;
}

export interface BusEventInput {
  readonly aggregateId: string;
  readonly seq: number;
  readonly type: string;
  readonly data: Record<string, unknown>;
  readonly createdAt: number;
}

export interface ExperimentalTextCompleteInput {
  readonly sessionId: string;
  readonly messageId: string;
  readonly text: string;
}

export interface ProviderRequestInput {
  readonly sessionId: string;
  readonly provider: string;
  readonly model: string;
  readonly messages: unknown[];
  readonly tools: Record<string, unknown>;
}

export interface ProviderResponseInput {
  readonly sessionId: string;
  readonly provider: string;
  readonly model: string;
  readonly text: string;
  readonly usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
}

export interface ProviderErrorInput {
  readonly sessionId: string;
  readonly provider: string;
  readonly model: string;
  readonly error: string;
}

export interface LspDiagnosticInput {
  readonly sessionId?: string;
  readonly filePath: string;
  readonly language: string;
  readonly diagnostics: Array<{
    readonly line: number;
    readonly character: number;
    readonly severity: "error" | "warning" | "info" | "hint";
    readonly message: string;
    readonly source?: string;
  }>;
}

export interface PermissionAskInput {
  readonly permissionId: string;
  readonly sessionId: string;
  readonly tool: string;
  readonly args: Record<string, unknown>;
}

export interface PermissionDecidedInput {
  readonly permissionId: string;
  readonly sessionId: string;
  readonly tool: string;
  readonly decision: "allow" | "deny";
  readonly rememberForSession: boolean;
}

export interface SnapshotInput {
  readonly sessionId: string;
  readonly seq: number;
  readonly ref?: string;
  readonly tool?: string;
}

export interface McpConnectedInput {
  readonly serverName: string;
  readonly transport: "stdio" | "streamable-http";
  readonly toolCount: number;
}

export interface McpToolCalledInput {
  readonly serverName: string;
  readonly toolName: string;
  readonly args: Record<string, unknown>;
}

export interface KernelTurnInput {
  readonly sessionId: string;
  readonly turnIndex: number;
  readonly agentName: string;
}

export type HookHandler<I, O = void> = (
  input: I,
  ctx: PluginContext
) => Promise<O> | Effect.Effect<O, unknown, never> | O;

export interface OpenCodeHooks {
  "tool.execute.before"?: HookHandler<ToolExecuteBeforeInput, ToolExecuteBeforeResult | void>;
  "tool.execute.after"?: HookHandler<ToolExecuteAfterInput, ToolExecuteAfterResult | void>;
  "tool.definition.transform"?: HookHandler<ToolDefinitionTransformInput, ToolDefinitionTransformInput | void>;
  "session.start"?: HookHandler<SessionLifecycleInput, void>;
  "session.end"?: HookHandler<SessionLifecycleInput, void>;
  "session.fork"?: HookHandler<SessionForkInput, void>;
  "session.abort"?: HookHandler<{ readonly sessionId: string; readonly reason?: string }, void>;
  "message.created"?: HookHandler<MessageCreatedInput, void>;
  "message.part.updated"?: HookHandler<MessagePartUpdatedInput, void>;
  "event"?: HookHandler<BusEventInput, void>;
  "experimental.text.complete"?: HookHandler<ExperimentalTextCompleteInput, { readonly text?: string } | void>;
  "provider.request"?: HookHandler<ProviderRequestInput, Partial<ProviderRequestInput> | void>;
  "provider.response"?: HookHandler<ProviderResponseInput, void>;
  "provider.error"?: HookHandler<ProviderErrorInput, void>;
  "lsp.diagnostic"?: HookHandler<LspDiagnosticInput, void>;
  "permission.ask"?: HookHandler<PermissionAskInput, { readonly decision?: PermissionDecision } | void>;
  "permission.decided"?: HookHandler<PermissionDecidedInput, void>;
  "snapshot.before"?: HookHandler<SnapshotInput, { readonly skip?: boolean } | void>;
  "snapshot.after"?: HookHandler<SnapshotInput, void>;
  "mcp.connected"?: HookHandler<McpConnectedInput, void>;
  "mcp.tool.called"?: HookHandler<McpToolCalledInput, void>;
  "kernel.turn.start"?: HookHandler<KernelTurnInput, void>;
  "kernel.turn.end"?: HookHandler<KernelTurnInput & { readonly finishReason: string }, void>;
  "config.loaded"?: HookHandler<Record<string, unknown>, Record<string, unknown> | void>;
}

export type HookName = keyof OpenCodeHooks;

export interface OpenCodePluginDefinition {
  readonly id: string;
  readonly name?: string;
  readonly version?: string;
  readonly weight?: number; // Deterministic ordering; lower runs first (default: 100)
  readonly setup?: (ctx: PluginContext) => Promise<void> | void;
  readonly hooks: OpenCodeHooks;
}

export function definePlugin(def: OpenCodePluginDefinition): OpenCodePluginDefinition {
  return {
    weight: 100,
    ...def,
  };
}
