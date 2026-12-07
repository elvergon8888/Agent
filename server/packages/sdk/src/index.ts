export interface SessionRecord {
  id: string;
  parentId: string | null;
  title: string;
  agent: string;
  model: string;
  createdAt: number;
  updatedAt: number;
}

export interface EventRecord {
  id: string;
  aggregateId: string;
  seq: number;
  type: string;
  data: Record<string, unknown>;
  createdAt: number;
}

export interface PromptRequest {
  text: string;
  agent?: string;
  model?: string;
  attachments?: Array<{ name: string; path: string; mimeType?: string }>;
}

export interface ToolDescriptor {
  name: string;
  namespace: string;
  description: string;
  parameters: Record<string, unknown>;
  source: "builtin" | "mcp" | "plugin";
}

export interface ProviderDescriptor {
  id: string;
  name: string;
  configured: boolean;
  envKey: string;
  baseUrl?: string;
}

export interface ModelDescriptor {
  id: string;
  providerId: string;
  name: string;
  contextLimit: number;
  outputLimit: number;
  reasoning: boolean;
  toolCall: boolean;
  cost?: { input: number; output: number };
}

export interface OpenCodeClientOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

export class OpenCodeClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenCodeClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`OpenCode API ${res.status} ${path}: ${body}`);
    }
    return (await res.json()) as T;
  }

  async createSession(input?: { title?: string; agent?: string; model?: string }): Promise<SessionRecord> {
    return this.request<SessionRecord>("/session", {
      method: "POST",
      body: JSON.stringify(input ?? {}),
    });
  }

  async listSessions(): Promise<SessionRecord[]> {
    return this.request<SessionRecord[]>("/session");
  }

  async getSession(id: string): Promise<{
    session: SessionRecord;
    messages: unknown[];
    parts: unknown[];
    todos: unknown[];
    snapshots: unknown[];
  }> {
    return this.request(`/session/${encodeURIComponent(id)}`);
  }

  async renameSession(id: string, title: string): Promise<SessionRecord> {
    return this.request<SessionRecord>(`/session/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    });
  }

  async deleteSession(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/session/${encodeURIComponent(id)}`, { method: "DELETE" });
  }

  async prompt(sessionId: string, body: PromptRequest): Promise<{ accepted: boolean; messageId: string }> {
    return this.request(`/session/${encodeURIComponent(sessionId)}/prompt`, {
      method: "POST",
      body: JSON.stringify(body),
    });
  }

  async abort(sessionId: string): Promise<{ aborted: boolean }> {
    return this.request(`/session/${encodeURIComponent(sessionId)}/abort`, {
      method: "POST",
    });
  }

  async fork(sessionId: string, atSeq?: number): Promise<SessionRecord> {
    return this.request<SessionRecord>(`/session/${encodeURIComponent(sessionId)}/fork`, {
      method: "POST",
      body: JSON.stringify({ atSeq }),
    });
  }

  async respondPermission(
    sessionId: string,
    permissionId: string,
    decision: "allow" | "deny",
    rememberForSession = false
  ): Promise<{ ok: boolean }> {
    return this.request(
      `/session/${encodeURIComponent(sessionId)}/permission/${encodeURIComponent(permissionId)}`,
      {
        method: "POST",
        body: JSON.stringify({ decision, rememberForSession }),
      }
    );
  }

  async revertSnapshot(sessionId: string, seq: number): Promise<{ reverted: boolean; seq: number }> {
    return this.request(`/session/${encodeURIComponent(sessionId)}/revert`, {
      method: "POST",
      body: JSON.stringify({ seq }),
    });
  }

  async getConfig(): Promise<Record<string, unknown>> {
    return this.request("/config");
  }

  async updateConfig(config: Record<string, unknown>): Promise<Record<string, unknown>> {
    return this.request("/config", {
      method: "PUT",
      body: JSON.stringify(config),
    });
  }

  async getProviders(): Promise<ProviderDescriptor[]> {
    return this.request("/providers");
  }

  async getModels(): Promise<ModelDescriptor[]> {
    return this.request("/models");
  }

  async listTools(): Promise<ToolDescriptor[]> {
    return this.request("/tools");
  }

  async connectMcp(server: string): Promise<{ connected: boolean; tools: string[] }> {
    return this.request(`/mcp/${encodeURIComponent(server)}/connect`, {
      method: "POST",
    });
  }

  async getLspStatus(lang: string): Promise<{ language: string; running: boolean; diagnosticsCount: number }> {
    return this.request(`/lsp/${encodeURIComponent(lang)}/status`);
  }

  onEvent(
    sessionId: string,
    handler: (event: EventRecord) => void,
    options?: { since?: number; onError?: (err: unknown) => void }
  ): () => void {
    const controller = new AbortController();
    const since = options?.since ?? 0;
    const url = `${this.baseUrl}/session/${encodeURIComponent(sessionId)}/events?since=${since}`;

    (async () => {
      try {
        const res = await this.fetchImpl(url, {
          headers: { Accept: "text/event-stream" },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) {
          throw new Error(`SSE connection failed: ${res.status}`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() ?? "";
          for (const frame of frames) {
            const dataLine = frame
              .split("\n")
              .find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const raw = dataLine.slice(5).trim();
            if (!raw || raw === "[DONE]") continue;
            try {
              const parsed = JSON.parse(raw) as EventRecord;
              handler(parsed);
            } catch {
              // Ignore malformed heartbeat frames
            }
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          options?.onError?.(err);
        }
      }
    })();

    return () => controller.abort();
  }
}

export function createClient(options: OpenCodeClientOptions): OpenCodeClient {
  return new OpenCodeClient(options);
}
