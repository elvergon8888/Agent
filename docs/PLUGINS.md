# OpenCode Plugin API & Hooks Reference

Plugins are TypeScript/JavaScript modules exporting a default `OpenCodePluginDefinition` created via `definePlugin(...)` from `@opencode/plugin-api`.
They are loaded from `filesDir/.config/opencode/plugins/` and from `opencode.json` (`"plugin": [...]`), and executed deterministically in ascending `weight` order (default `100`).

## Hooks (24)
1. `tool.execute.before`: Inspect, rewrite `args`, `overrideTool`, `replace` output, or `block` execution (`{ action: "block", reason }`).
2. `tool.execute.after`: Post-process tool output or append feedback.
3. `tool.definition.transform`: Transform tool name, description, or JSON schema before exposure to LLM.
4. `session.start`: Fired when a new session is created.
5. `session.end`: Fired when a session is deleted/closed.
6. `session.fork`: Fired after a session is forked at a given `seq`.
7. `session.abort`: Fired when an active turn is aborted.
8. `message.created`: Fired when a user or assistant message is persisted.
9. `message.part.updated`: Fired on every streaming delta or part update.
10. `event`: Fired for every event passing through `EventBus` (no bypass).
11. `experimental.text.complete`: Transform completed assistant text.
12. `provider.request`: Intercept or modify `messages` / `tools` before calling the AI SDK provider.
13. `provider.response`: Observe completed provider text and token usage.
14. `provider.error`: Observe provider errors.
15. `lsp.diagnostic`: Fired when an LSP server publishes diagnostics.
16. `permission.ask`: Override or inspect permission policy before prompting the user.
17. `permission.decided`: Fired after the user allows or denies a permission request.
18. `snapshot.before`: Optionally skip a git snapshot (`{ skip: true }`).
19. `snapshot.after`: Fired after a git snapshot ref is created.
20. `mcp.connected`: Fired when an MCP server connects (`stdio` or `streamable-http`).
21. `mcp.tool.called`: Fired before invoking an MCP tool.
22. `kernel.turn.start`: Fired at the beginning of each agentic loop step.
23. `kernel.turn.end`: Fired at the end of each agentic loop step with `finishReason`.
24. `config.loaded`: Fired when `opencode.json` is loaded or updated.
