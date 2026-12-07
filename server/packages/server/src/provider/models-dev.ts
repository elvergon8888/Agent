import fs from "node:fs";
import path from "node:path";

export interface ModelsDevModel {
  id: string;
  providerId: string;
  name: string;
  contextLimit: number;
  outputLimit: number;
  reasoning: boolean;
  toolCall: boolean;
  cost?: { input: number; output: number };
}

export interface ModelsDevProvider {
  id: string;
  name: string;
  env: string[];
  npm?: string;
  api?: string;
  models: Record<string, {
    id: string;
    name: string;
    reasoning?: boolean;
    tool_call?: boolean;
    limit?: { context?: number; output?: number };
    cost?: { input?: number; output?: number };
  }>;
}

const MODELS_DEV_URL = "https://models.dev/api.json";

export class ModelsDevCatalog {
  private cache: Record<string, ModelsDevProvider> = {};
  private readonly cacheFile: string;
  private lastFetch = 0;

  constructor(cacheDir: string) {
    this.cacheFile = path.join(cacheDir, "models-dev-cache.json");
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (fs.existsSync(this.cacheFile)) {
        const raw = fs.readFileSync(this.cacheFile, "utf8");
        this.cache = JSON.parse(raw) as Record<string, ModelsDevProvider>;
      }
    } catch {
      this.cache = {};
    }
  }

  private saveToDisk(): void {
    try {
      fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true });
      fs.writeFileSync(this.cacheFile, JSON.stringify(this.cache), "utf8");
    } catch {
      // ignore disk cache write failure
    }
  }

  async refresh(force = false): Promise<void> {
    const now = Date.now();
    if (!force && Object.keys(this.cache).length > 0 && now - this.lastFetch < 60 * 60 * 1000) {
      return;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(MODELS_DEV_URL, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = (await res.json()) as Record<string, ModelsDevProvider>;
        this.cache = data;
        this.lastFetch = now;
        this.saveToDisk();
      }
    } catch {
      // Offline fallback uses disk cache if present
    }
  }

  listProviders(): Array<{ id: string; name: string; envKey: string; configured: boolean; baseUrl?: string }> {
    const builtinIds = [
      { id: "anthropic", name: "Anthropic", envKey: "ANTHROPIC_API_KEY" },
      { id: "openai", name: "OpenAI", envKey: "OPENAI_API_KEY" },
      { id: "google", name: "Google Gemini", envKey: "GOOGLE_GENERATIVE_AI_API_KEY" },
      { id: "amazon-bedrock", name: "Amazon Bedrock", envKey: "AWS_ACCESS_KEY_ID" },
      { id: "azure", name: "Azure OpenAI", envKey: "AZURE_OPENAI_API_KEY" },
      { id: "google-vertex", name: "Google Vertex AI", envKey: "GOOGLE_VERTEX_PROJECT" },
      { id: "ollama", name: "Ollama (Local/LAN)", envKey: "OLLAMA_BASE_URL" },
    ];

    const merged = new Map<string, { id: string; name: string; envKey: string; configured: boolean; baseUrl?: string }>();
    for (const p of builtinIds) {
      merged.set(p.id, { ...p, configured: Boolean(process.env[p.envKey]) });
    }

    for (const [id, p] of Object.entries(this.cache)) {
      const envKey = p.env?.[0] ?? `${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
      if (!merged.has(id)) {
        merged.set(id, {
          id,
          name: p.name || id,
          envKey,
          configured: Boolean(process.env[envKey]),
          baseUrl: p.api,
        });
      }
    }

    return Array.from(merged.values());
  }

  listModels(): ModelsDevModel[] {
    const out: ModelsDevModel[] = [];
    for (const [providerId, provider] of Object.entries(this.cache)) {
      if (!provider.models) continue;
      for (const [modelId, m] of Object.entries(provider.models)) {
        out.push({
          id: `${providerId}/${modelId}`,
          providerId,
          name: m.name ?? modelId,
          contextLimit: m.limit?.context ?? 128000,
          outputLimit: m.limit?.output ?? 8192,
          reasoning: Boolean(m.reasoning),
          toolCall: m.tool_call !== false,
          cost:
            m.cost?.input !== undefined && m.cost?.output !== undefined
              ? { input: m.cost.input, output: m.cost.output }
              : undefined,
        });
      }
    }
    return out;
  }
}
