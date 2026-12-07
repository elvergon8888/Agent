import type { EventBus } from "../../event-bus/bus.js";
import type { SessionStore } from "../../session/store.js";
import type { ToolService } from "../service.js";
import { createBashTool } from "./bash.js";
import { createReadTool } from "./read.js";
import { createWriteTool } from "./write.js";
import { createEditTool } from "./edit.js";
import { createGlobTool } from "./glob.js";
import { createGrepTool } from "./grep.js";
import { createLsTool } from "./ls.js";
import { createWebfetchTool } from "./webfetch.js";
import { createTaskTool } from "./task.js";
import { createTodoTool } from "./todo.js";

export function registerBuiltinTools(
  tools: ToolService,
  store: SessionStore,
  bus: EventBus,
  getShell: () => string | undefined
): void {
  tools.register(createBashTool(getShell));
  tools.register(createReadTool());
  tools.register(createWriteTool());
  tools.register(createEditTool());
  tools.register(createGlobTool());
  tools.register(createGrepTool());
  tools.register(createLsTool());
  tools.register(createWebfetchTool());
  tools.register(createTaskTool());
  tools.register(createTodoTool(store, bus));
}
