# OpenCode Loopback HTTP & SSE Contract (`127.0.0.1:<port>`)

## Endpoints
- `GET /health` — Server readiness, workspace path, and loaded plugins.
- `POST /session` — Create session (`{ title?, agent?, model? }`).
- `GET /session` — List all sessions ordered by `updated_at DESC`.
- `GET /session/:id` — Projections (`session`, `messages`, `parts`, `todos`, `snapshots`) and folded `state`.
- `PATCH /session/:id` — Rename or update session metadata.
- `DELETE /session/:id` — Abort active turn and delete session.
- `GET /session/:id/events?since=<seq>` — Server-Sent Events stream replaying events with `seq > since` and streaming live events.
- `GET /events` — Global SSE stream across all sessions (used by Logs panel).
- `POST /session/:id/prompt` — Submit user prompt (`{ text, agent?, model?, attachments? }`).
- `POST /session/:id/abort` — Interrupt active Effect-TS fiber.
- `POST /session/:id/fork` — Fork session by copying event prefix up to `{ atSeq? }`.
- `POST /session/:id/revert` — Revert workspace to git snapshot at `{ seq }`.
- `POST /session/:id/permission/:pid` — Resolve `permission.ask` (`{ decision: "allow" | "deny", rememberForSession }`).
- `GET /config` & `PUT /config` — Read/update validated `opencode.json`.
- `GET /providers` & `POST /providers/keys` — List providers & inject API keys from `EncryptedSharedPreferences`.
- `GET /models` — Dynamic model catalog from `models.dev`.
- `GET /tools` — List registered built-in, MCP, and plugin tools.
- `POST /mcp/:server/connect` — Connect configured MCP server.
- `GET /lsp/:lang/status` — Running status and diagnostics count for language server.

## SSE Events
`session.created`, `session.updated`, `user.message`, `message.created`, `message.part.updated`, `tool.call.started`, `tool.call.finished`, `permission.ask`, `permission.decided`, `todo.updated`, `snapshot.created`, `error`.
