import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { LspServerConfig, OpenCodeConfig } from "../config/schema.js";
import type { PluginManager } from "../plugin/loader.js";

export interface LspDiagnostic {
  line: number;
  character: number;
  severity: "error" | "warning" | "info" | "hint";
  message: string;
  source?: string;
}

interface LspInstance {
  language: string;
  config: LspServerConfig;
  proc: ChildProcessWithoutNullStreams;
  nextId: number;
  pending: Map<number, { resolve: (v: unknown) => void; reject: (e: unknown) => void }>;
  buffer: Buffer;
  initialized: boolean;
  versions: Map<string, number>;
}

export class LspClientManager {
  private readonly servers = new Map<string, LspInstance>();
  private readonly diagnostics = new Map<string, LspDiagnostic[]>();

  constructor(
    private readonly workspaceDir: string,
    private readonly getConfig: () => OpenCodeConfig,
    private readonly plugins: PluginManager
  ) {}

  private findLanguageForFile(filePath: string): { lang: string; cfg: LspServerConfig } | null {
    const ext = path.extname(filePath).toLowerCase();
    const lspCfg = this.getConfig().lsp;
    for (const [lang, cfg] of Object.entries(lspCfg)) {
      if (cfg.enabled && cfg.extensions.includes(ext)) {
        return { lang, cfg };
      }
    }
    return null;
  }

  private async ensureStarted(lang: string, cfg: LspServerConfig): Promise<LspInstance | null> {
    const existing = this.servers.get(lang);
    if (existing && !existing.proc.killed) return existing;

    try {
      const proc = spawn(cfg.command, cfg.args, {
        cwd: this.workspaceDir,
        env: process.env,
        stdio: ["pipe", "pipe", "pipe"],
      });

      const instance: LspInstance = {
        language: lang,
        config: cfg,
        proc,
        nextId: 1,
        pending: new Map(),
        buffer: Buffer.alloc(0),
        initialized: false,
        versions: new Map(),
      };

      proc.stdout.on("data", (chunk: Buffer) => this.handleData(instance, chunk));
      proc.on("exit", () => {
        this.servers.delete(lang);
      });
      proc.on("error", () => {
        this.servers.delete(lang);
      });

      this.servers.set(lang, instance);

      await this.sendRequest(instance, "initialize", {
        processId: process.pid,
        rootUri: pathToFileURL(this.workspaceDir).href,
        capabilities: {
          textDocument: {
            publishDiagnostics: { relatedInformation: true },
            synchronization: { didSave: true, willSave: false },
          },
        },
        initializationOptions: cfg.initializationOptions ?? {},
      });
      this.sendNotification(instance, "initialized", {});
      instance.initialized = true;
      return instance;
    } catch {
      return null;
    }
  }

  private handleData(inst: LspInstance, chunk: Buffer): void {
    inst.buffer = Buffer.concat([inst.buffer, chunk]);
    while (true) {
      const headerEnd = inst.buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) break;
      const header = inst.buffer.slice(0, headerEnd).toString("ascii");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        inst.buffer = inst.buffer.slice(headerEnd + 4);
        continue;
      }
      const len = Number(match[1]);
      const bodyStart = headerEnd + 4;
      if (inst.buffer.length < bodyStart + len) break;

      const bodyStr = inst.buffer.slice(bodyStart, bodyStart + len).toString("utf8");
      inst.buffer = inst.buffer.slice(bodyStart + len);

      try {
        const msg = JSON.parse(bodyStr) as {
          id?: number;
          method?: string;
          params?: Record<string, unknown>;
          result?: unknown;
          error?: unknown;
        };
        if (msg.id !== undefined && inst.pending.has(msg.id)) {
          const p = inst.pending.get(msg.id)!;
          inst.pending.delete(msg.id);
          if (msg.error) p.reject(msg.error);
          else p.resolve(msg.result);
        } else if (msg.method === "textDocument/publishDiagnostics" && msg.params) {
          this.onPublishDiagnostics(inst.language, msg.params);
        }
      } catch {
        // ignore malformed JSON-RPC frame
      }
    }
  }

  private onPublishDiagnostics(language: string, params: Record<string, unknown>): void {
    const uri = String(params.uri ?? "");
    const rawDiags = Array.isArray(params.diagnostics) ? params.diagnostics : [];
    const sevMap: Record<number, LspDiagnostic["severity"]> = {
      1: "error",
      2: "warning",
      3: "info",
      4: "hint",
    };

    const parsed: LspDiagnostic[] = rawDiags.map((d: Record<string, unknown>) => {
      const range = (d.range as { start?: { line?: number; character?: number } }) ?? {};
      return {
        line: (range.start?.line ?? 0) + 1,
        character: (range.start?.character ?? 0) + 1,
        severity: sevMap[Number(d.severity ?? 1)] ?? "error",
        message: String(d.message ?? ""),
        source: typeof d.source === "string" ? d.source : language,
      };
    });

    this.diagnostics.set(uri, parsed);
    void this.plugins.runHook("lsp.diagnostic", {
      filePath: uri,
      language,
      diagnostics: parsed,
    });
  }

  private writeFrame(inst: LspInstance, payload: Record<string, unknown>): void {
    const json = JSON.stringify(payload);
    const bytes = Buffer.byteLength(json, "utf8");
    inst.proc.stdin.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
  }

  private sendRequest(inst: LspInstance, method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = inst.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        inst.pending.delete(id);
        reject(new Error(`LSP timeout: ${method}`));
      }, 5000);
      inst.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.writeFrame(inst, { jsonrpc: "2.0", id, method, params });
    });
  }

  private sendNotification(inst: LspInstance, method: string, params: Record<string, unknown>): void {
    this.writeFrame(inst, { jsonrpc: "2.0", method, params });
  }

  async notifyFileChanged(filePath: string): Promise<LspDiagnostic[]> {
    const abs = path.isAbsolute(filePath) ? filePath : path.resolve(this.workspaceDir, filePath);
    const match = this.findLanguageForFile(abs);
    if (!match) return [];

    const inst = await this.ensureStarted(match.lang, match.cfg);
    if (!inst) return [];

    const uri = pathToFileURL(abs).href;
    const text = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "";
    const prevVersion = inst.versions.get(uri);

    if (prevVersion === undefined) {
      inst.versions.set(uri, 1);
      this.sendNotification(inst, "textDocument/didOpen", {
        textDocument: {
          uri,
          languageId: match.lang,
          version: 1,
          text,
        },
      });
    } else {
      const nextVersion = prevVersion + 1;
      inst.versions.set(uri, nextVersion);
      this.sendNotification(inst, "textDocument/didChange", {
        textDocument: { uri, version: nextVersion },
        contentChanges: [{ text }],
      });
    }

    // Brief settle window for publishDiagnostics
    await new Promise((r) => setTimeout(r, 250));
    return this.diagnostics.get(uri) ?? [];
  }

  getStatus(language: string): { language: string; running: boolean; diagnosticsCount: number } {
    const inst = this.servers.get(language);
    let count = 0;
    for (const diags of this.diagnostics.values()) {
      count += diags.filter((d) => d.source === language || true).length;
    }
    return {
      language,
      running: Boolean(inst && !inst.proc.killed),
      diagnosticsCount: count,
    };
  }

  shutdownAll(): void {
    for (const inst of this.servers.values()) {
      try {
        inst.proc.kill();
      } catch {
        // ignore
      }
    }
    this.servers.clear();
  }
}
