import fs from "node:fs";
import path from "node:path";
import { OpenCodeConfigSchema, type OpenCodeConfig } from "./schema.js";

export class ConfigManager {
  private config: OpenCodeConfig;
  private readonly configPath: string;

  constructor(private readonly configDir: string, private readonly workspaceDir: string) {
    // Workspace opencode.json takes precedence if present, else filesDir/.config/opencode/opencode.json
    const wsConfig = path.join(workspaceDir, "opencode.json");
    const userConfig = path.join(configDir, "opencode.json");
    this.configPath = fs.existsSync(wsConfig) ? wsConfig : userConfig;
    this.config = this.load();
  }

  load(): OpenCodeConfig {
    if (!fs.existsSync(this.configPath)) {
      const defaults = OpenCodeConfigSchema.parse({});
      this.save(defaults);
      return defaults;
    }
    const raw = fs.readFileSync(this.configPath, "utf8");
    const parsedJson = JSON.parse(raw) as unknown;
    this.config = OpenCodeConfigSchema.parse(parsedJson);
    return this.config;
  }

  get(): OpenCodeConfig {
    return this.config;
  }

  getPath(): string {
    return this.configPath;
  }

  save(nextRaw: unknown): OpenCodeConfig {
    const validated = OpenCodeConfigSchema.parse(nextRaw);
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    fs.writeFileSync(this.configPath, JSON.stringify(validated, null, 2) + "\n", "utf8");
    this.config = validated;
    return validated;
  }
}
