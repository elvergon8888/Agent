import fs from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { openSqliteDatabase } from "./db/client.js";
import { runMigrations } from "./db/migrations.js";
import { ConfigManager } from "./config/loader.js";
import { SessionStore } from "./session/store.js";
import { SnapshotEngine } from "./session/snapshot.js";
import { EventBus } from "./event-bus/bus.js";
import { ModelsDevCatalog } from "./provider/models-dev.js";
import { ProviderRegistry } from "./provider/registry.js";
import { SmallModelService } from "./provider/small-model.js";
import { PluginManager } from "./plugin/loader.js";
import { PermissionInterceptor } from "./permission/interceptor.js";
import { LspClientManager } from "./lsp/client.js";
import { ToolService } from "./tool/service.js";
import { registerBuiltinTools } from "./tool/builtins/index.js";
import { McpClientManager } from "./mcp/client.js";
import { AgentRegistry } from "./agent/registry.js";
import { AgenticKernel } from "./agent/kernel.js";
import { createApiApp } from "./routes/api.js";

export interface BootstrapOptions {
  workspaceDir: string;
  configDir: string;
  dbPath: string;
  promptsDir: string;
  port: number;
}

export async function startServer(opts: BootstrapOptions) {
  fs.mkdirSync(opts.workspaceDir, { recursive: true });
  fs.mkdirSync(opts.configDir, { recursive: true });

  const db = openSqliteDatabase(opts.dbPath);
  runMigrations(db);
  console.log("sqlite ok");

  const config = new ConfigManager(opts.configDir, opts.workspaceDir);
  const store = new SessionStore(db);
  const snapshots = new SnapshotEngine(opts.workspaceDir);
  const bus = new EventBus(store);

  const plugins = new PluginManager(
    opts.configDir,
    opts.workspaceDir,
    () => config.get(),
    async (sessionId, type, data) => {
      await bus.publish(sessionId, type, data);
    }
  );
  bus.attachPluginManager(plugins);
  await plugins.loadAll();
  await plugins.runHook("config.loaded", config.get() as unknown as Record<string, unknown>);

  const catalog = new ModelsDevCatalog(opts.configDir);
  void catalog.refresh();

  const providerRegistry = new ProviderRegistry(() => config.get());
  const smallModel = new SmallModelService(() => config.get(), providerRegistry);
  const permissions = new PermissionInterceptor(() => config.get(), bus, plugins);
  const lsp = new LspClientManager(opts.workspaceDir, () => config.get(), plugins);

  const tools = new ToolService(
    opts.workspaceDir,
    () => config.get(),
    bus,
    plugins,
    permissions,
    snapshots,
    lsp
  );
  registerBuiltinTools(tools, store, bus, () => config.get().shell);

  const mcp = new McpClientManager(() => config.get(), tools, plugins);
  void mcp.connectAllEnabled();

  const agents = new AgentRegistry(opts.promptsDir);
  const kernel = new AgenticKernel(
    () => config.get(),
    store,
    bus,
    providerRegistry,
    smallModel,
    tools,
    plugins,
    agents
  );

  const app = createApiApp({
    config,
    store,
    snapshots,
    bus,
    catalog,
    tools,
    permissions,
    mcp,
    lsp,
    plugins,
    kernel,
  });

  const server = serve({
    fetch: app.fetch,
    hostname: "127.0.0.1",
    port: opts.port,
  });

  const address = server.address();
  const actualPort = typeof address === "object" && address ? address.port : opts.port;

  // Signal Android ServerService with ephemeral port
  console.log(`OPENCODE_READY_PORT=${actualPort}`);

  return { server, port: actualPort, db, lsp };
}

// Direct entrypoint for nodejs-mobile / CLI
const isMain =
  typeof process !== "undefined" &&
  (process.argv[1]?.endsWith("index.js") ||
    process.argv[1]?.endsWith("bundle.cjs") ||
    process.env.OPENCODE_AUTOSTART === "1");

if (isMain) {
  const workspaceDir = process.env.OPENCODE_WORKSPACE ?? path.join(process.cwd(), "workspace");
  const configDir = process.env.OPENCODE_CONFIG_DIR ?? path.join(process.cwd(), ".config", "opencode");
  const dbPath = process.env.OPENCODE_DB_PATH ?? path.join(configDir, "opencode.db");
  const promptsDir = process.env.OPENCODE_PROMPTS_DIR ?? path.join(process.cwd(), "prompts");
  const port = Number(process.env.OPENCODE_PORT ?? "0");

  void startServer({ workspaceDir, configDir, dbPath, promptsDir, port });
}
