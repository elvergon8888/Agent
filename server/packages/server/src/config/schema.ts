import { z } from "zod";

export const PermissionPolicyValueSchema = z.union([
  z.enum(["allow", "ask", "deny"]),
  z.record(z.string(), z.enum(["allow", "ask", "deny"])),
]);

export const McpServerConfigSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("stdio"),
    command: z.string(),
    args: z.array(z.string()).default([]),
    env: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean().default(true),
  }),
  z.object({
    type: z.literal("streamable-http"),
    url: z.string().url(),
    headers: z.record(z.string(), z.string()).optional(),
    enabled: z.boolean().default(true),
  }),
]);

export const LspServerConfigSchema = z.object({
  command: z.string(),
  args: z.array(z.string()).default([]),
  extensions: z.array(z.string()).default([]),
  initializationOptions: z.record(z.string(), z.unknown()).optional(),
  enabled: z.boolean().default(true),
});

export const CustomProviderSchema = z.object({
  name: z.string().optional(),
  npm: z.string().optional(),
  baseUrl: z.string().optional(),
  apiKeyEnv: z.string().optional(),
  models: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
});

export const OpenCodeConfigSchema = z.object({
  $schema: z.string().optional(),
  model: z.string().default("anthropic/claude-sonnet-4-20250514"),
  small_model: z.string().optional(),
  default_agent: z.enum(["build", "plan", "general"]).default("build"),
  codeMode: z.boolean().default(true),
  shell: z.string().optional(),
  maxTokensBudget: z.number().int().positive().default(120000),
  permission: z
    .record(z.string(), PermissionPolicyValueSchema)
    .default({
      read: "allow",
      glob: "allow",
      grep: "allow",
      ls: "allow",
      todo: "allow",
      webfetch: "ask",
      write: "ask",
      edit: "ask",
      bash: {
        "ls*": "allow",
        "cat*": "allow",
        "git status*": "allow",
        "git diff*": "allow",
        "git log*": "allow",
        "*": "ask",
      },
      task: "allow",
    }),
  plugin: z.array(z.string()).default([]),
  mcp: z.record(z.string(), McpServerConfigSchema).default({}),
  lsp: z.record(z.string(), LspServerConfigSchema).default({
    typescript: { command: "typescript-language-server", args: ["--stdio"], extensions: [".ts", ".tsx", ".js", ".jsx"], enabled: true },
    python: { command: "pylsp", args: [], extensions: [".py"], enabled: true },
    go: { command: "gopls", args: ["serve"], extensions: [".go"], enabled: true },
    cpp: { command: "clangd", args: [], extensions: [".c", ".cpp", ".h", ".hpp"], enabled: true },
  }),
  provider: z.record(z.string(), CustomProviderSchema).default({}),
});

export type OpenCodeConfig = z.infer<typeof OpenCodeConfigSchema>;
export type McpServerConfig = z.infer<typeof McpServerConfigSchema>;
export type LspServerConfig = z.infer<typeof LspServerConfigSchema>;
