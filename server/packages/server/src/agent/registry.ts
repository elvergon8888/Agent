import fs from "node:fs";
import path from "node:path";

export interface AgentDefinition {
  readonly name: "build" | "plan" | "general";
  readonly description: string;
  readonly mode: "primary" | "subagent" | "all";
  readonly systemPrompt: string;
  readonly permissionOverrides?: Record<string, "allow" | "ask" | "deny">;
}

const FALLBACK_PROMPTS: Record<"build" | "plan" | "general", string> = {
  build:
    "You are OpenCode (build agent), an expert autonomous coding agent with full workspace tool access. Inspect before editing, verify with tests/diagnostics, and never fabricate results.",
  plan:
    "You are OpenCode (plan agent), a read-only analysis and planning agent. Explore the codebase and produce a concrete plan without modifying files.",
  general:
    "You are OpenCode (general subagent). Complete the assigned subtask thoroughly and return a concise, verified summary.",
};

function loadPromptFile(promptsDir: string, name: "build" | "plan" | "general"): string {
  const filePath = path.join(promptsDir, `${name}.txt`);
  try {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, "utf8").trim();
    }
  } catch {
    // fallback
  }
  return FALLBACK_PROMPTS[name];
}

export class AgentRegistry {
  private readonly agents = new Map<string, AgentDefinition>();

  constructor(promptsDir: string) {
    this.agents.set("build", {
      name: "build",
      description: "Default full-access coding agent for development work.",
      mode: "primary",
      systemPrompt: loadPromptFile(promptsDir, "build"),
    });

    this.agents.set("plan", {
      name: "plan",
      description: "Read-only agent for analysis, exploration, and planning.",
      mode: "primary",
      systemPrompt: loadPromptFile(promptsDir, "plan"),
      permissionOverrides: {
        write: "deny",
        edit: "deny",
        bash: "ask",
      },
    });

    this.agents.set("general", {
      name: "general",
      description: "General subagent for complex searches and multi-step subtasks.",
      mode: "subagent",
      systemPrompt: loadPromptFile(promptsDir, "general"),
    });
  }

  get(name: string): AgentDefinition {
    return this.agents.get(name) ?? this.agents.get("build")!;
  }

  list(): AgentDefinition[] {
    return Array.from(this.agents.values());
  }
}
