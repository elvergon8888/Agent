#!/usr/bin/env node
import readline from "node:readline";
import fs from "node:fs";
import path from "node:path";
import { createClient, type OpenCodeClient } from "@opencode/sdk";
import { startServer } from "../index.js";

function parseArgs(argv: string[]) {
  const args = argv.slice(2);
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { command: positional[0] ?? "tui", rest: positional.slice(1), flags };
}

async function runHeadless(client: OpenCodeClient, promptText: string, printOnly: boolean) {
  const session = await client.createSession({ title: promptText.slice(0, 40) });
  await new Promise<void>((resolve) => {
    const unsub = client.onEvent(session.id, (ev) => {
      if (ev.type === "message.part.updated") {
        const delta = ev.data.delta;
        if (typeof delta === "string") process.stdout.write(delta);
      } else if (ev.type === "permission.ask") {
        // In headless --print mode without interactive TTY, deny ask by default
        const pid = String(ev.data.permissionId ?? "");
        void client.respondPermission(session.id, pid, printOnly ? "deny" : "allow");
      } else if (ev.type === "session.updated" && ev.data.busy === false) {
        process.stdout.write("\n");
        unsub();
        resolve();
      } else if (ev.type === "error") {
        process.stderr.write(`\nError: ${String(ev.data.error)}\n`);
        unsub();
        resolve();
      }
    });
    void client.prompt(session.id, { text: promptText });
  });
}

async function runInteractiveTui(client: OpenCodeClient) {
  const sessions = await client.listSessions();
  let active = sessions[0] ?? (await client.createSession({ title: "TUI Session" }));

  console.log(`\x1b[36mOpenCode TUI v2.0\x1b[0m — Session: ${active.title} (${active.id})`);
  console.log("Commands: /sessions, /new, /models, /tools, /fork, /abort, /quit");

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: "\x1b[32mopencode>\x1b[0m ",
  });

  let unsub = client.onEvent(active.id, (ev) => {
    if (ev.type === "message.part.updated" && typeof ev.data.delta === "string") {
      process.stdout.write(ev.data.delta);
    } else if (ev.type === "tool.call.started") {
      console.log(`\n\x1b[33m[tool] ${String(ev.data.tool)}\x1b[0m`);
    } else if (ev.type === "permission.ask") {
      const pid = String(ev.data.permissionId ?? "");
      const tool = String(ev.data.tool ?? "");
      rl.question(`\n\x1b[35mAllow ${tool}? [y/N]: \x1b[0m`, (ans) => {
        const dec = ans.trim().toLowerCase() === "y" ? "allow" : "deny";
        void client.respondPermission(active.id, pid, dec);
      });
    } else if (ev.type === "session.updated" && ev.data.busy === false) {
      process.stdout.write("\n");
      rl.prompt();
    }
  });

  rl.prompt();
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      rl.prompt();
      return;
    }
    if (trimmed === "/quit" || trimmed === "/exit") {
      unsub();
      rl.close();
      process.exit(0);
    }
    if (trimmed === "/sessions") {
      const list = await client.listSessions();
      for (const s of list) console.log(`- ${s.id} | ${s.title} (${s.agent})`);
      rl.prompt();
      return;
    }
    if (trimmed === "/new") {
      unsub();
      active = await client.createSession({ title: "New Session" });
      console.log(`Switched to ${active.id}`);
      rl.prompt();
      return;
    }
    if (trimmed === "/models") {
      const models = await client.getModels();
      for (const m of models.slice(0, 25)) console.log(`- ${m.id} (${m.name})`);
      rl.prompt();
      return;
    }
    if (trimmed === "/tools") {
      const tools = await client.listTools();
      for (const t of tools) console.log(`- ${t.name} [${t.source}]`);
      rl.prompt();
      return;
    }
    if (trimmed === "/fork") {
      active = await client.fork(active.id);
      console.log(`Forked -> ${active.id}`);
      rl.prompt();
      return;
    }
    if (trimmed === "/abort") {
      await client.abort(active.id);
      rl.prompt();
      return;
    }

    await client.prompt(active.id, { text: trimmed });
  });
}

async function main() {
  const { command, rest, flags } = parseArgs(process.argv);
  const serverUrl =
    (typeof flags.url === "string" ? flags.url : undefined) ??
    process.env.OPENCODE_SERVER_URL ??
    `http://127.0.0.1:${process.env.OPENCODE_PORT ?? "4096"}`;

  if (command === "init") {
    const cfgPath = path.join(process.cwd(), "opencode.json");
    if (!fs.existsSync(cfgPath)) {
      fs.writeFileSync(cfgPath, JSON.stringify({ model: "anthropic/claude-sonnet-4-20250514" }, null, 2));
      console.log(`Initialized ${cfgPath}`);
    } else {
      console.log(`${cfgPath} already exists`);
    }
    return;
  }

  if (command === "serve") {
    await startServer({
      workspaceDir: process.env.OPENCODE_WORKSPACE ?? process.cwd(),
      configDir: process.env.OPENCODE_CONFIG_DIR ?? path.join(process.cwd(), ".opencode"),
      dbPath: process.env.OPENCODE_DB_PATH ?? path.join(process.cwd(), ".opencode", "opencode.db"),
      promptsDir: process.env.OPENCODE_PROMPTS_DIR ?? path.join(process.cwd(), "prompts"),
      port: Number(flags.port ?? process.env.OPENCODE_PORT ?? "4096"),
    });
    return;
  }

  const client = createClient({ baseUrl: serverUrl });

  if (command === "models") {
    const models = await client.getModels();
    console.log(JSON.stringify(models, null, 2));
    return;
  }
  if (command === "sessions") {
    const sessions = await client.listSessions();
    console.log(JSON.stringify(sessions, null, 2));
    return;
  }
  if (command === "auth") {
    const providers = await client.getProviders();
    console.log(JSON.stringify(providers, null, 2));
    return;
  }
  if (command === "run" || flags.print) {
    const promptText = rest.join(" ") || (typeof flags.print === "string" ? flags.print : "");
    await runHeadless(client, promptText, Boolean(flags.print));
    return;
  }

  await runInteractiveTui(client);
}

void main();
