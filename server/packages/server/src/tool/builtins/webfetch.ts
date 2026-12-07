import type { ToolDefinition } from "../service.js";

export function createWebfetchTool(): ToolDefinition {
  return {
    name: "webfetch",
    namespace: "builtin",
    source: "builtin",
    description: "Fetch a URL over HTTP/HTTPS and return its text or JSON content.",
    parameters: {
      type: "object",
      properties: {
        url: { type: "string", description: "The HTTP/HTTPS URL to fetch." },
      },
      required: ["url"],
    },
    execute: async (args) => {
      const url = String(args.url ?? "");
      const res = await fetch(url, {
        headers: { "User-Agent": "OpenCode-Android/2.0" },
      });
      const contentType = res.headers.get("content-type") ?? "";
      const raw = await res.text();
      const text = contentType.includes("text/html")
        ? raw.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
        : raw;

      return {
        url,
        status: res.status,
        contentType,
        content: text.slice(0, 32_000),
      };
    },
  };
}
