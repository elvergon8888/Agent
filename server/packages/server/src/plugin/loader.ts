import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Effect } from "effect";
import type {
  HookName,
  OpenCodeHooks,
  OpenCodePluginDefinition,
  PluginContext,
} from "@opencode/plugin-api";
import type { OpenCodeConfig } from "../config/schema.js";

/** Valor final de un hook después de esperar Promises y ejecutar Effects. */
type ResolvedHookValue<T> = T extends Effect.Effect<infer A, unknown, never> ? A : Awaited<T>;
type HookResult<K extends HookName> = ResolvedHookValue<
  ReturnType<NonNullable<OpenCodeHooks[K]>>
>;

export class PluginManager {
  private readonly plugins: OpenCodePluginDefinition[] = [];

  constructor(
    private readonly configDir: string,
    private readonly workspaceDir: string,
    private readonly getConfig: () => OpenCodeConfig,
    private readonly emitEvent: (sessionId: string, type: string, data: Record<string, unknown>) => Promise<void>
  ) {}

  register(plugin: OpenCodePluginDefinition): void {
    this.plugins.push({ weight: 100, ...plugin });
    this.plugins.sort((a, b) => {
      const wa = a.weight ?? 100;
      const wb = b.weight ?? 100;
      if (wa !== wb) return wa - wb;
      return a.id.localeCompare(b.id);
    });
  }

  async loadAll(): Promise<void> {
    const candidates = new Set<string>();
    const pluginsDir = path.join(this.configDir, "plugins");
    if (fs.existsSync(pluginsDir)) {
      for (const entry of fs.readdirSync(pluginsDir)) {
        if (entry.endsWith(".js") || entry.endsWith(".mjs") || entry.endsWith(".ts")) {
          candidates.add(path.join(pluginsDir, entry));
        }
      }
    }

    for (const p of this.getConfig().plugin) {
      const resolved = path.isAbsolute(p) ? p : path.resolve(this.workspaceDir, p);
      if (fs.existsSync(resolved)) {
        candidates.add(resolved);
      }
    }

    for (const filePath of candidates) {
      try {
        const mod = (await import(pathToFileURL(filePath).href)) as {
          default?: OpenCodePluginDefinition;
        };
        if (mod.default && typeof mod.default === "object" && mod.default.hooks) {
          this.register(mod.default);
          if (mod.default.setup) {
            await mod.default.setup(this.buildContext(undefined));
          }
        }
      } catch (err) {
        console.error(`[PluginManager] Failed to load plugin ${filePath}:`, err);
      }
    }
  }

  private buildContext(sessionId?: string): PluginContext {
    return {
      sessionId,
      workspaceDir: this.workspaceDir,
      emitEvent: async (type, data) => {
        if (sessionId) {
          await this.emitEvent(sessionId, type, data);
        }
      },
      getConfig: () => this.getConfig() as unknown as Record<string, unknown>,
    };
  }

  async runHook<K extends HookName>(
    hookName: K,
    input: Parameters<NonNullable<OpenCodeHooks[K]>>[0],
    sessionId?: string
  ): Promise<HookResult<K> | undefined> {
    const ctx = this.buildContext(sessionId);
    let lastResult: unknown = undefined;

    for (const plugin of this.plugins) {
      const handler = plugin.hooks[hookName] as
        | ((i: unknown, c: PluginContext) => unknown)
        | undefined;
      if (!handler) continue;

      const raw = handler(input, ctx);
      let resolved: unknown;
      if (Effect.isEffect(raw)) {
        resolved = await Effect.runPromise(raw as Effect.Effect<unknown, unknown, never>);
      } else {
        resolved = await raw;
      }

      if (resolved !== undefined) {
        lastResult = resolved;
        // Short-circuit if a tool.execute.before hook blocks or replaces
        if (
          hookName === "tool.execute.before" &&
          typeof resolved === "object" &&
          resolved !== null &&
          ("action" in resolved) &&
          ((resolved as { action: string }).action === "block" ||
            (resolved as { action: string }).action === "replace")
        ) {
          return resolved as HookResult<K>;
        }
      }
    }

    return lastResult as HookResult<K> | undefined;
  }

  listLoaded(): Array<{ id: string; name?: string; weight: number }> {
    return this.plugins.map((p) => ({
      id: p.id,
      name: p.name,
      weight: p.weight ?? 100,
    }));
  }
}
