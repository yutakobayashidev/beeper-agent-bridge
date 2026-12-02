import { createHash } from "node:crypto";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import { activeSubscriptionFilter, chatIdsSchema, messageEventName } from "../delivery/enqueue";
import type { ChatIdResolver } from "../mcp-events/events";
import type { BridgeDatabase } from "../storage/database";
import { deliveries, mcpEventCallbacks, subscriptions } from "../storage/schema";

/**
 * Tool arguments carry only what to watch. Unknown keys, such as a destination URL, are dropped:
 * the operator binds each connection to its receiver (ADR 0003).
 */
export const chatSubscriptionInput = z.object({
  chatIds: chatIdsSchema,
  events: z.array(messageEventName).min(1).max(2).default(["beeper.message.received"]),
});

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const keepChatIds: ChatIdResolver = async (chatIds) => chatIds;

function toolSubscriptionId(connectionId: string, eventName: string, chatIdsJson: string) {
  return `sub_${hash(JSON.stringify(["tool", connectionId, eventName, chatIdsJson]))}`;
}

async function canonical(input: unknown, resolveChatIds: ChatIdResolver) {
  const params = chatSubscriptionInput.parse(input);
  const chatIds = await resolveChatIds(params.chatIds);
  return { events: [...new Set(params.events)], chatIdsJson: JSON.stringify([...new Set(chatIds)].toSorted()) };
}

type ToolOptions = { now?: number; resolveChatIds?: ChatIdResolver };

/** Subscribe the connection's own receiver to the chats. Idempotent per connection, event, and chat set. */
export async function subscribeChats(
  connectionId: string,
  input: unknown,
  database: BridgeDatabase,
  options: ToolOptions = {},
) {
  const { events, chatIdsJson } = await canonical(input, options.resolveChatIds ?? keepChatIds);
  const now = options.now ?? Date.now();
  const ids = database.transaction((tx) =>
    events.map((eventName) => {
      const id = toolSubscriptionId(connectionId, eventName, chatIdsJson);
      const old = tx.select().from(subscriptions).where(eq(subscriptions.id, id)).get();
      const active = old && !old.cancelledAt;
      tx.insert(subscriptions)
        .values({ id, connectionId, eventName, chatIdsJson, createdAt: now, expiresAt: null, cancelledAt: null })
        .onConflictDoUpdate({
          target: subscriptions.id,
          set: { cancelledAt: null, createdAt: active ? old.createdAt : now },
        })
        .run();
      return id;
    }),
  );
  return {
    subscriptions: listChatSubscriptions(connectionId, database, now).subscriptions.filter((s) => ids.includes(s.id)),
  };
}

/** Cancel the connection's subscriptions for exactly these chats and events. Other connections are untouched. */
export async function unsubscribeChats(
  connectionId: string,
  input: unknown,
  database: BridgeDatabase,
  options: ToolOptions = {},
) {
  const { events, chatIdsJson } = await canonical(input, options.resolveChatIds ?? keepChatIds);
  const now = options.now ?? Date.now();
  const ids = events.map((eventName) => toolSubscriptionId(connectionId, eventName, chatIdsJson));
  const cancelled = database.transaction((tx) => {
    const active = tx
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .where(and(inArray(subscriptions.id, ids), isNull(subscriptions.cancelledAt)))
      .all()
      .map((row) => row.id);
    if (active.length) {
      tx.update(subscriptions).set({ cancelledAt: now }).where(inArray(subscriptions.id, active)).run();
      tx.update(deliveries)
        .set({ status: "cancelled", settledAt: now })
        .where(and(inArray(deliveries.subscriptionId, active), eq(deliveries.status, "queued")))
        .run();
    }
    return active;
  });
  return { cancelled: cancelled.length };
}

/** The connection's active tool subscriptions. MCP Events subscriptions are managed through `events/*`. */
export function listChatSubscriptions(connectionId: string, database: BridgeDatabase, now = Date.now()) {
  const rows = database
    .select({ subscription: subscriptions })
    .from(subscriptions)
    .leftJoin(mcpEventCallbacks, eq(mcpEventCallbacks.subscriptionId, subscriptions.id))
    .where(
      and(
        eq(subscriptions.connectionId, connectionId),
        isNull(mcpEventCallbacks.subscriptionId),
        activeSubscriptionFilter(now),
      ),
    )
    .all();
  return {
    subscriptions: rows.map(({ subscription }) => ({
      id: subscription.id,
      event: subscription.eventName,
      chatIds: chatIdsSchema.parse(JSON.parse(subscription.chatIdsJson)),
      since: new Date(subscription.createdAt).toISOString(),
    })),
  };
}
