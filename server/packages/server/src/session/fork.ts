import crypto from "node:crypto";
import type { SessionStore, SessionSummary } from "./store.js";

export function forkSession(
  store: SessionStore,
  sourceSessionId: string,
  atSeq?: number
): SessionSummary {
  const source = store.getSessionSummary(sourceSessionId);
  if (!source) {
    throw new Error(`Source session not found: ${sourceSessionId}`);
  }

  const allEvents = store.getEvents(sourceSessionId, 0);
  const cutoffSeq = atSeq ?? (allEvents.length > 0 ? allEvents[allEvents.length - 1].seq : 0);
  const prefix = allEvents.filter((e) => e.seq <= cutoffSeq);

  const newId = crypto.randomUUID();
  const forkTitle = `${source.title} (fork @${cutoffSeq})`;

  // Replay prefix into new session aggregate
  store.createSession({
    id: newId,
    parentId: sourceSessionId,
    title: forkTitle,
    agent: source.agent,
    model: source.model,
    workspaceDir: source.workspaceDir,
  });

  // Remap message IDs deterministically per fork so projections stay isolated
  const msgMap = new Map<string, string>();
  const mapMsgId = (oldId: unknown): string | undefined => {
    if (typeof oldId !== "string" || oldId.length === 0) return undefined;
    let mapped = msgMap.get(oldId);
    if (!mapped) {
      mapped = `${newId}:${oldId}`;
      msgMap.set(oldId, mapped);
    }
    return mapped;
  };

  for (const ev of prefix) {
    if (ev.type === "session.created") continue;
    const cloned: Record<string, unknown> = { ...ev.data };
    if (cloned.messageId) cloned.messageId = mapMsgId(cloned.messageId);
    if (cloned.partId) cloned.partId = `${newId}:${String(cloned.partId)}`;
    if (cloned.callId) cloned.callId = `${newId}:${String(cloned.callId)}`;
    if (ev.type === "session.updated" && typeof cloned.title === "string") {
      cloned.title = forkTitle;
    }
    store.appendEvent(newId, ev.type, cloned);
  }

  return store.getSessionSummary(newId)!;
}
