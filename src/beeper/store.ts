import { and, eq } from "drizzle-orm";
import type { BeeperWatchChat } from "./adapter";
import type { BeeperListenerStore } from "./listener";
import { activeSubscriptionFilter, chatIdsSchema, enqueueMessageEvent } from "../delivery/enqueue";
import type { BridgeDatabase } from "../storage/database";
import { chatCheckpoints, seenMessages, subscriptions } from "../storage/schema";

/** Persist observations, matching deliveries, and the checkpoint in one transaction. */
export function createBeeperListenerStore(database: BridgeDatabase): BeeperListenerStore {
  return {
    getCheckpoint(targetId, chatId) {
      return database
        .select()
        .from(chatCheckpoints)
        .where(and(eq(chatCheckpoints.targetId, targetId), eq(chatCheckpoints.chatId, chatId)))
        .get();
    },
    commitPage({ targetId, chatId, checkpoint, messages }) {
      database.transaction((tx) => {
        for (const message of messages) {
          const inserted = tx
            .insert(seenMessages)
            .values({ targetId, chatId, messageId: message.messageId, observedAt: message.observedAt })
            .onConflictDoNothing()
            .run();
          if (inserted.changes) {
            const { eventName, ...data } = message;
            enqueueMessageEvent(tx, eventName, data);
          }
        }
        tx.insert(chatCheckpoints)
          .values({ targetId, chatId, ...checkpoint })
          .onConflictDoUpdate({ target: [chatCheckpoints.targetId, chatCheckpoints.chatId], set: checkpoint })
          .run();
      });
    },
  };
}

/** The union of chats selected by active subscriptions, each watched from its earliest subscription. */
export function listWatchChats(database: BridgeDatabase, now = Date.now()): BeeperWatchChat[] {
  const startedAt = new Map<string, number>();
  for (const row of database.select().from(subscriptions).where(activeSubscriptionFilter(now)).all())
    for (const chatId of chatIdsSchema.parse(JSON.parse(row.chatIdsJson)))
      startedAt.set(chatId, Math.min(startedAt.get(chatId) ?? row.createdAt, row.createdAt));
  return [...startedAt]
    .map(([chatId, time]) => ({ chatId, startedAt: new Date(time).toISOString() }))
    .toSorted((a, b) => a.chatId.localeCompare(b.chatId));
}
