# OpenCode Android Architecture

## Overview
OpenCode Android reproduces the full `anomalyco/opencode` v2 client-server architecture standalone on Android 10 (API 29) without Termux, external binaries, or root access.

## Topology
- **Server (`server/packages/server`)**: TypeScript + Hono + Effect-TS running inside `nodejs-mobile` (`libnode.so`), packaged directly inside the APK (`lib/arm64-v8a/libnode.so`) and loaded from `applicationInfo.nativeLibraryDir` when `ServerService` starts (ForegroundService with `PARTIAL_WAKE_LOCK`). `libbash.so` and packaged LSP binaries are resolved from `nativeLibraryDir` / `filesDir/bin/` automatically with zero user setup. Listens exclusively on `127.0.0.1` using an ephemeral port communicated to `MainActivity` via `LocalBinder`.
- **UI Client (`app/`)**: Kotlin + Jetpack Compose (Material 3) consuming SSE (`/session/:id/events?since=seq`) and folding events purely via `EventFolder.foldEvents`.
- **Embedded Terminal (`app/src/main/assets/terminal/` + `pty_bridge.cpp`)**: WebView terminal backed by a POSIX PTY (`posix_openpt` / `fork` / `execve`) running interactive shells and the `opencode` TUI directly against `127.0.0.1`.
- **SDK (`server/packages/sdk`)**: Typed HTTP+SSE client used by the CLI/TUI and mirrored by `OpenCodeSdkBridge.kt`.

## Core Engines
1. **Provider Engine**: Vercel AI SDK (`ai`, `@ai-sdk/*`) supporting Anthropic, OpenAI, Google, Bedrock, Azure, Vertex, Ollama, and custom OpenAI-compatible endpoints. Model catalog and pricing are resolved dynamically from `models.dev`. `small_model` handles auxiliary tasks (session titles).
2. **Agentic Kernel v2**: Implemented with Effect-TS (`Effect.gen`, `Fiber`, `Effect.all`) following `Processor -> Prompt -> LLM -> ToolCall -> Result`. Injects deterministic feedback (LSP diagnostics, `bash` stderr, git diff) after every mutating tool call.
3. **Tool Engine**: Location-scoped `ToolService` with `transform` and CodeMode (`<namespace>_<tool>`), 10 built-in tools (`bash`, `read`, `write`, `edit`, `glob`, `grep`, `ls`, `webfetch`, `task`, `todo`), plus MCP and plugin tools.
4. **Session Engine**: SQLite event store (`event(id, aggregate_id, seq, type, data_json, created_at)`) with single-transaction projections (`session`, `message`, `part`, `todo`, `snapshot`, `permission`), prefix fork by `seq`, and git shadow worktree snapshots.
5. **Permission Interceptor**: Native engine check against `opencode.json` (`allow`/`ask`/`deny` + glob patterns for `bash`), emitting `permission.ask` over SSE and propagating denials as typed defects to the LLM.
