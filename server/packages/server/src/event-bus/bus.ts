import { Effect, PubSub, Stream } from "effect";
import type { SessionStore } from "../session/store.js";
import type { StoredEvent } from "../session/fold.js";
import type { PluginManager } from "../plugin/loader.js";

export type EventSubscriber = (event: StoredEvent) => void;

export class EventBus {
  private readonly subscribers = new Map<string, Set<EventSubscriber>>();
  private readonly globalSubscribers = new Set<EventSubscriber>();
  private readonly pubsub = Effect.runSync(PubSub.unbounded<StoredEvent>());
  private pluginManager?: PluginManager;

  constructor(private readonly store: SessionStore) {}

  attachPluginManager(pm: PluginManager): void {
    this.pluginManager = pm;
  }

  subscribe(sessionId: string, fn: EventSubscriber): () => void {
    let set = this.subscribers.get(sessionId);
    if (!set) {
      set = new Set();
      this.subscribers.set(sessionId, set);
    }
    set.add(fn);
    return () => {
      set?.delete(fn);
    };
  }

  subscribeAll(fn: EventSubscriber): () => void {
    this.globalSubscribers.add(fn);
    return () => {
      this.globalSubscribers.delete(fn);
    };
  }

  streamEffect(): Stream.Stream<StoredEvent> {
    return Stream.fromPubSub(this.pubsub);
  }

  async publish(aggregateId: string, type: string, data: Record<string, unknown>): Promise<StoredEvent> {
    const ev = this.store.appendEvent(aggregateId, type, data);

    Effect.runSync(PubSub.publish(this.pubsub, ev));

    const sessionSubs = this.subscribers.get(aggregateId);
    if (sessionSubs) {
      for (const fn of sessionSubs) {
        try {
          fn(ev);
        } catch {
          // isolate subscriber failure
        }
      }
    }

    for (const fn of this.globalSubscribers) {
      try {
        fn(ev);
      } catch {
        // isolate subscriber failure
      }
    }

    if (this.pluginManager) {
      await this.pluginManager.runHook("event", {
        aggregateId: ev.aggregateId,
        seq: ev.seq,
        type: ev.type,
        data: ev.data,
        createdAt: ev.createdAt,
      }, aggregateId);
    }

    return ev;
  }
}
