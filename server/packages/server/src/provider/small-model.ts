import { generateText } from "ai";
import type { OpenCodeConfig } from "../config/schema.js";
import type { ProviderRegistry } from "./registry.js";

export class SmallModelService {
  constructor(
    private readonly getConfig: () => OpenCodeConfig,
    private readonly registry: ProviderRegistry
  ) {}

  async generateSessionTitle(userPrompt: string): Promise<string> {
    const cfg = this.getConfig();
    const spec = cfg.small_model || cfg.model;
    try {
      const resolved = this.registry.resolve(spec);
      const result = await generateText({
        model: resolved.languageModel,
        system:
          "Generate a concise 3 to 6 word title for this coding session. Output only the title, no quotes or punctuation.",
        prompt: userPrompt.slice(0, 500),
        maxTokens: 32,
      });
      const clean = result.text.trim().replace(/^["']|["']$/g, "");
      return clean || userPrompt.slice(0, 40);
    } catch {
      return userPrompt.trim().split(/\s+/).slice(0, 6).join(" ") || "New Session";
    }
  }
}
