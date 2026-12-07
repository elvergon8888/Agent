import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { createAzure } from "@ai-sdk/azure";
import { createVertex } from "@ai-sdk/google-vertex";
import type { LanguageModelV1 } from "ai";
import type { OpenCodeConfig } from "../config/schema.js";

export interface ResolvedModel {
  providerId: string;
  modelId: string;
  languageModel: LanguageModelV1;
}

export class ProviderRegistry {
  constructor(private readonly getConfig: () => OpenCodeConfig) {}

  resolve(spec: string): ResolvedModel {
    const slash = spec.indexOf("/");
    const providerId = slash > 0 ? spec.slice(0, slash) : "anthropic";
    const modelId = slash > 0 ? spec.slice(slash + 1) : spec;
    const cfg = this.getConfig();
    const custom = cfg.provider[providerId];

    switch (providerId) {
      case "anthropic": {
        const anthropic = createAnthropic({
          apiKey: process.env.ANTHROPIC_API_KEY,
          baseURL: custom?.baseUrl,
        });
        return { providerId, modelId, languageModel: anthropic(modelId) };
      }

      case "openai": {
        const openai = createOpenAI({
          apiKey: process.env.OPENAI_API_KEY,
          baseURL: custom?.baseUrl,
          compatibility: "strict",
        });
        return { providerId, modelId, languageModel: openai(modelId) };
      }

      case "google": {
        const google = createGoogleGenerativeAI({
          apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY ?? process.env.GEMINI_API_KEY,
          baseURL: custom?.baseUrl,
        });
        return { providerId, modelId, languageModel: google(modelId) };
      }

      case "amazon-bedrock":
      case "bedrock": {
        const bedrock = createAmazonBedrock({
          region: process.env.AWS_REGION ?? "us-east-1",
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
          sessionToken: process.env.AWS_SESSION_TOKEN,
        });
        return { providerId, modelId, languageModel: bedrock(modelId) };
      }

      case "azure": {
        const azure = createAzure({
          apiKey: process.env.AZURE_OPENAI_API_KEY,
          resourceName: process.env.AZURE_RESOURCE_NAME,
          baseURL: custom?.baseUrl,
        });
        return { providerId, modelId, languageModel: azure(modelId) };
      }

      case "google-vertex":
      case "vertex": {
        const vertex = createVertex({
          project: process.env.GOOGLE_VERTEX_PROJECT,
          location: process.env.GOOGLE_VERTEX_LOCATION ?? "us-central1",
        });
        return { providerId, modelId, languageModel: vertex(modelId) };
      }

      case "ollama": {
        const baseURL = custom?.baseUrl ?? process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434/v1";
        const ollama = createOpenAI({
          apiKey: process.env.OLLAMA_API_KEY ?? "ollama",
          baseURL,
          compatibility: "compatible",
        });
        return { providerId, modelId, languageModel: ollama(modelId) };
      }

      default: {
        // Any OpenAI-compatible endpoint configured in opencode.json or env
        const apiKeyEnv = custom?.apiKeyEnv ?? `${providerId.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_API_KEY`;
        const compat = createOpenAI({
          apiKey: process.env[apiKeyEnv] ?? process.env.OPENAI_API_KEY ?? "sk-compat",
          baseURL: custom?.baseUrl ?? process.env.OPENAI_BASE_URL,
          compatibility: "compatible",
        });
        return { providerId, modelId, languageModel: compat(modelId) };
      }
    }
  }
}
