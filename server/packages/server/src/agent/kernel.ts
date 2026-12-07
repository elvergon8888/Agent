import crypto from "node:crypto";
import { Cause, Effect, Exit, Fiber, Runtime } from "effect";
import { streamText, jsonSchema, type CoreMessage, type CoreTool } from "ai";
import type { OpenCodeConfig } from "../config/schema.js";
import type { EventBus } from "../event-bus/bus.js";
import type { SessionStore } from "../session/store.js";
import type { FoldedMessage } from "../session/fold.js";
import type { ProviderRegistry } from "../provider/registry.js";
import type { SmallModelService } from "../provider/small-model.js";
import type { ToolService, ToolExecutionOutcome } from "../tool/service.js";
import type { PluginManager } from "../plugin/loader.js";
import type { AgentRegistry } from "./registry.js";

export interface PromptInput {
  sessionId: string;
  text: string;
  agent?: string;
  model?: string;
  attachments?: Array<{ name: string; path: string; mimeType?: string }>;
}

export class AgenticKernel {
  private readonly activeFibers = new Map<string, Fiber.RuntimeFiber<void, unknown>>();
  private readonly runtime = Runtime.defaultRuntime;

  constructor(
    private readonly getConfig: () => OpenCodeConfig,
    private readonly store: SessionStore,
    private readonly bus: EventBus,
    private readonly providers: ProviderRegistry,
    private readonly smallModel: SmallModelService,
    private readonly tools: ToolService,
    private readonly plugins: PluginManager,
    private readonly agents: AgentRegistry
  ) {}

  async submitPrompt(input: PromptInput): Promise<{ messageId: string }> {
    const userMessageId = crypto.randomUUID();
    const summary = this.store.getSessionSummary(input.sessionId);
    if (!summary) {
      throw new Error(`Session not found: ${input.sessionId}`);
    }

    const attachmentNote =
      input.attachments && input.attachments.length > 0
        ? `\n\n[Attached files: ${input.attachments.map((a) => `${a.name} (${a.path})`).join(", ")}]`
        : "";

    await this.bus.publish(input.sessionId, "user.message", {
      messageId: userMessageId,
      role: "user",
      text: `${input.text}${attachmentNote}`,
      agent: input.agent ?? summary.agent,
      model: input.model ?? summary.model ?? this.getConfig().model,
    });

    await this.plugins.runHook(
      "message.created",
      {
        sessionId: input.sessionId,
        messageId: userMessageId,
        role: "user",
        content: input.text,
      },
      input.sessionId
    );

    // Generate concise title on first turn using small_model
    const state = this.store.getSessionState(input.sessionId);
    if (state.messages.length <= 1 && summary.title === "New Session") {
      void this.smallModel.generateSessionTitle(input.text).then((title) =>
        this.bus.publish(input.sessionId, "session.updated", { title })
      );
    }

    // Abort any existing fiber on this session before starting a new turn
    await this.abortSession(input.sessionId);

    const program = this.runAgentLoop(input.sessionId, {
      agentName: input.agent ?? summary.agent ?? this.getConfig().default_agent,
      modelSpec: input.model || summary.model || this.getConfig().model,
    });

    const fiber = Runtime.runFork(this.runtime)(program);
    this.activeFibers.set(input.sessionId, fiber);

    void Effect.runPromise(Fiber.await(fiber)).then((exit) => {
      if (this.activeFibers.get(input.sessionId) === fiber) {
        this.activeFibers.delete(input.sessionId);
      }
      if (Exit.isFailure(exit) && !Cause.isInterruptedOnly(exit.cause)) {
        const msg = Cause.pretty(exit.cause);
        void this.bus.publish(input.sessionId, "error", { error: msg });
      }
    });

    return { messageId: userMessageId };
  }

  async abortSession(sessionId: string): Promise<boolean> {
    const fiber = this.activeFibers.get(sessionId);
    if (!fiber) return false;
    this.activeFibers.delete(sessionId);
    await Effect.runPromise(Fiber.interrupt(fiber));
    await this.bus.publish(sessionId, "session.updated", { busy: false });
    await this.plugins.runHook("session.abort", { sessionId, reason: "user_abort" }, sessionId);
    return true;
  }

  private runAgentLoop(
    sessionId: string,
    opts: { agentName: string; modelSpec: string }
  ): Effect.Effect<void, unknown> {
    const self = this;
    return Effect.gen(function* () {
      yield* Effect.promise(() =>
        self.bus.publish(sessionId, "session.updated", {
          busy: true,
          agent: opts.agentName,
          model: opts.modelSpec,
        })
      );

      const agent = self.agents.get(opts.agentName);
      const maxSteps = 25;
      const toolResultsHistory: CoreMessage[] = [];

      for (let turnIndex = 0; turnIndex < maxSteps; turnIndex++) {
        yield* Effect.promise(() =>
          self.plugins.runHook(
            "kernel.turn.start",
            { sessionId, turnIndex, agentName: agent.name },
            sessionId
          )
        );

        const state = self.store.getSessionState(sessionId);
        const coreMessages = self.buildCoreMessages(state.messages, toolResultsHistory);
        const toolDefs = yield* Effect.promise(() => self.tools.listTools());
        const aiTools = self.toAiSdkTools(toolDefs);
        const resolvedModel = self.providers.resolve(opts.modelSpec);

        const assistantMsgId = crypto.randomUUID();
        yield* Effect.promise(() =>
          self.bus.publish(sessionId, "message.created", {
            messageId: assistantMsgId,
            role: "assistant",
            agent: agent.name,
            model: opts.modelSpec,
          })
        );

        const reqHook = yield* Effect.promise(() =>
          self.plugins.runHook(
            "provider.request",
            {
              sessionId,
              provider: resolvedModel.providerId,
              model: resolvedModel.modelId,
              messages: coreMessages,
              tools: aiTools,
            },
            sessionId
          )
        );

        const streamResult = yield* Effect.tryPromise({
          try: async () => {
            const result = streamText({
              model: resolvedModel.languageModel,
              system: agent.systemPrompt,
              messages: (reqHook?.messages as CoreMessage[]) ?? coreMessages,
              tools: (reqHook?.tools as Record<string, CoreTool>) ?? aiTools,
            });

            let fullText = "";
            const textPartId = `${assistantMsgId}:text`;
            const reasoningPartId = `${assistantMsgId}:reasoning`;
            const toolCalls: Array<{ toolCallId: string; toolName: string; args: Record<string, unknown> }> = [];

            for await (const part of result.fullStream) {
              if (part.type === "text-delta") {
                fullText += part.textDelta;
                await self.bus.publish(sessionId, "message.part.updated", {
                  messageId: assistantMsgId,
                  partId: textPartId,
                  type: "text",
                  delta: part.textDelta,
                });
              } else if (part.type === "reasoning") {
                await self.bus.publish(sessionId, "message.part.updated", {
                  messageId: assistantMsgId,
                  partId: reasoningPartId,
                  type: "reasoning",
                  delta: part.textDelta,
                });
              } else if (part.type === "tool-call") {
                toolCalls.push({
                  toolCallId: part.toolCallId,
                  toolName: part.toolName,
                  args: (part.args as Record<string, unknown>) ?? {},
                });
              } else if (part.type === "error") {
                throw part.error instanceof Error ? part.error : new Error(String(part.error));
              }
            }

            const usage = await result.usage.catch(() => undefined);
            const finishReason = await result.finishReason.catch(() => "stop");

            if (fullText.length > 0) {
              await self.plugins.runHook(
                "experimental.text.complete",
                { sessionId, messageId: assistantMsgId, text: fullText },
                sessionId
              );
            }

            await self.plugins.runHook(
              "provider.response",
              {
                sessionId,
                provider: resolvedModel.providerId,
                model: resolvedModel.modelId,
                text: fullText,
                usage: usage
                  ? {
                      promptTokens: usage.promptTokens,
                      completionTokens: usage.completionTokens,
                      totalTokens: usage.totalTokens,
                    }
                  : undefined,
              },
              sessionId
            );

            return { fullText, toolCalls, finishReason };
          },
          catch: (err) => {
            const msg = err instanceof Error ? err.message : String(err);
            void self.plugins.runHook(
              "provider.error",
              {
                sessionId,
                provider: resolvedModel.providerId,
                model: resolvedModel.modelId,
                error: msg,
              },
              sessionId
            );
            return err;
          },
        });

        yield* Effect.promise(() =>
          self.plugins.runHook(
            "kernel.turn.end",
            {
              sessionId,
              turnIndex,
              agentName: agent.name,
              finishReason: String(streamResult.finishReason),
            },
            sessionId
          )
        );

        if (streamResult.toolCalls.length === 0) {
          break;
        }

        // Record assistant tool-call turn in scratch history
        toolResultsHistory.push({
          role: "assistant",
          content: streamResult.toolCalls.map((tc) => ({
            type: "tool-call" as const,
            toolCallId: tc.toolCallId,
            toolName: tc.toolName,
            args: tc.args,
          })),
        });

        // Execute tool calls with structured Effect concurrency
        const outcomes = yield* Effect.all(
          streamResult.toolCalls.map((tc) =>
            Effect.promise(() =>
              self.tools.execute(tc.toolName, tc.args, {
                sessionId,
                callId: tc.toolCallId,
                messageId: assistantMsgId,
                workspaceDir: self.tools.workspaceDir,
                agentName: agent.name,
                agentPermissions: agent.permissionOverrides,
                spawnSubagent: async (subAgentName, subPrompt) => {
                  const sub = self.store.createSession({
                    parentId: sessionId,
                    title: `Subagent(${subAgentName})`,
                    agent: subAgentName,
                    model: opts.modelSpec,
                    workspaceDir: self.tools.workspaceDir,
                  });
                  await self.submitPrompt({
                    sessionId: sub.session.id,
                    text: subPrompt,
                    agent: subAgentName,
                    model: opts.modelSpec,
                  });
                  const subFiber = self.activeFibers.get(sub.session.id);
                  if (subFiber) {
                    await Effect.runPromise(Fiber.await(subFiber));
                  }
                  const subState = self.store.getSessionState(sub.session.id);
                  const lastAssistant = [...subState.messages]
                    .reverse()
                    .find((m) => m.role === "assistant");
                  return (
                    lastAssistant?.parts
                      .filter((p) => p.type === "text")
                      .map((p) => p.text ?? "")
                      .join("\n") || "(subagent produced no text output)"
                  );
                },
              })
            )
          ),
          { concurrency: "unbounded" }
        );

        // Deterministic feedback injection: LSP diagnostics + stderr + diff
        toolResultsHistory.push({
          role: "tool",
          content: streamResult.toolCalls.map((tc, idx) => ({
            type: "tool-result" as const,
            toolCallId: tc.toolCallId,
            toolName: tc.toolName,
            result: self.formatDeterministicFeedback(outcomes[idx]),
          })),
        });
      }

      yield* Effect.promise(() =>
        self.bus.publish(sessionId, "session.updated", { busy: false })
      );
    });
  }

  private formatDeterministicFeedback(outcome: ToolExecutionOutcome): unknown {
    const feedback: Record<string, unknown> = {
      output: outcome.output,
      isError: outcome.isError,
    };
    if (outcome.stderr && outcome.stderr.trim().length > 0) {
      feedback.stderr = outcome.stderr;
    }
    if (outcome.diff && outcome.diff.trim().length > 0) {
      feedback.diff = outcome.diff;
    }
    if (outcome.diagnostics && outcome.diagnostics.length > 0) {
      feedback.lspDiagnostics = outcome.diagnostics;
    }
    return feedback;
  }

  private buildCoreMessages(
    persisted: FoldedMessage[],
    inTurnToolHistory: CoreMessage[]
  ): CoreMessage[] {
    const budgetChars = this.getConfig().maxTokensBudget * 4;
    const base: CoreMessage[] = [];

    for (const m of persisted) {
      if (m.role !== "user" && m.role !== "assistant") continue;
      const text = m.parts
        .filter((p) => p.type === "text")
        .map((p) => p.text ?? "")
        .join("\n")
        .trim();
      if (!text) continue;
      base.push({ role: m.role, content: text });
    }

    const combined = [...base, ...inTurnToolHistory];
    // Trim oldest messages if exceeding token budget
    let totalChars = combined.reduce((acc, m) => acc + JSON.stringify(m).length, 0);
    while (totalChars > budgetChars && combined.length > 2) {
      const removed = combined.shift()!;
      totalChars -= JSON.stringify(removed).length;
    }
    return combined;
  }

  private toAiSdkTools(
    defs: Array<{
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    }>
  ): Record<string, CoreTool> {
    const out: Record<string, CoreTool> = {};
    for (const d of defs) {
      out[d.name] = {
        description: d.description,
        parameters: jsonSchema(d.parameters as Parameters<typeof jsonSchema>[0]),
      };
    }
    return out;
  }
}
