import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { OpenCodeConfig } from "../config/schema.js";
import type { ToolService } from "../tool/service.js";
import type { PluginManager } from "../plugin/loader.js";

export class McpClientManager {
  private readonly clients = new Map<string, Client>();

  constructor(
    private readonly getConfig: () => OpenCodeConfig,
    private readonly tools: ToolService,
    private readonly plugins: PluginManager
  ) {}

  async connectServer(serverName: string): Promise<{ connected: boolean; tools: string[] }> {
    const cfg = this.getConfig().mcp[serverName];
    if (!cfg || !cfg.enabled) {
      throw new Error(`MCP server '${serverName}' not found or disabled in opencode.json`);
    }

    const existing = this.clients.get(serverName);
    if (existing) {
      await existing.close().catch(() => {});
      this.clients.delete(serverName);
    }

    const client = new Client(
      { name: "opencode-android", version: "2.0.0" },
      { capabilities: {} }
    );

    if (cfg.type === "stdio") {
      const transport = new StdioClientTransport({
        command: cfg.command,
        args: cfg.args,
        env: { ...(process.env as Record<string, string>), ...(cfg.env ?? {}) },
      });
      await client.connect(transport);
    } else {
      const transport = new StreamableHTTPClientTransport(new URL(cfg.url), {
        requestInit: cfg.headers ? { headers: cfg.headers } : undefined,
      });
      await client.connect(transport);
    }

    this.clients.set(serverName, client);

    const listed = await client.listTools();
    const injectedNames: string[] = [];

    for (const mcpTool of listed.tools) {
      const registeredName = `${serverName}_${mcpTool.name}`;
      injectedNames.push(registeredName);
      this.tools.register({
        name: mcpTool.name,
        namespace: serverName,
        source: "mcp",
        description: mcpTool.description ?? `MCP tool ${mcpTool.name} from ${serverName}`,
        parameters: (mcpTool.inputSchema as Record<string, unknown>) ?? {
          type: "object",
          properties: {},
        },
        execute: async (args, ctx) => {
          await this.plugins.runHook(
            "mcp.tool.called",
            { serverName, toolName: mcpTool.name, args },
            ctx.sessionId
          );
          const result = await client.callTool({
            name: mcpTool.name,
            arguments: args,
          });
          return result;
        },
      });
    }

    await this.plugins.runHook("mcp.connected", {
      serverName,
      transport: cfg.type,
      toolCount: injectedNames.length,
    });

    return { connected: true, tools: injectedNames };
  }

  async connectAllEnabled(): Promise<void> {
    const mcpMap = this.getConfig().mcp;
    for (const [name, cfg] of Object.entries(mcpMap)) {
      if (cfg.enabled) {
        await this.connectServer(name).catch((err) => {
          console.error(`[MCP] Failed to connect ${name}:`, err);
        });
      }
    }
  }
}
