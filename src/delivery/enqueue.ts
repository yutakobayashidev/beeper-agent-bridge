import { createHash } from "node:crypto";
import { and, eq, gt, isNull, or } from "drizzle-orm";
import { z } from "zod";
import type { BridgeDatabase } from "../storage/database";
import { deliveries, subscriptions } from "../storage/schema";

export const messageEventName = z.enum(["beeper.message.received", "beeper.message.sent"]);
export type MessageEventName = z.infer<typeof messageEventName>;
export const chatIdsSchema = z.array(z.string().min(1).max(512)).min(1).max(50);
export const messageEventData = z
  .object({
    targetId: z.string(),
    accountId: z.string(),
    chatId: z.string(),
    messageId: z.string(),
    observedAt: z.iso.datetime({ offset: true }),
    occurredAt: z.iso.datetime({ offset: true }).optional(),
    senderName: z.string().optional(),
    excerpt: z.string().max(1000),
  })
  .strict();
export type MessageEventData = z.infer<typeof messageEventData>;

const hash = (value: string) => createHash("sha256").update(value).digest("hex");

/** Retries and every subscription share one event ID, so receivers can deduplicate on it. */
export function messageEventId(data: Pick<MessageEventData, "targetId" | "chatId" | "messageId">) {
  return `evt_${hash(JSON.stringify([data.targetId, data.chatId, data.messageId]))}`;
}

export function activeSubscriptionFilter(now: number) {
  return and(isNull(subscriptions.cancelledAt), or(isNull(subscriptions.expiresAt), gt(subscriptions.expiresAt, now)));
}

/** Queue one delivery per active subscription that selects the chat. Call inside the observation's transaction. */
export function enqueueMessageEvent(
  database: Pick<BridgeDatabase, "select" | "insert">,
  name: MessageEventName,
  input: MessageEventData,
  now = Date.now(),
) {
  messageEventName.parse(name);
  const data = messageEventData.parse(input);
  const eventId = messageEventId(data);
  const body = JSON.stringify({ eventId, name, timestamp: data.occurredAt ?? data.observedAt, data });
  for (const row of database
    .select()
    .from(subscriptions)
    .where(and(eq(subscriptions.eventName, name), activeSubscriptionFilter(now)))
    .all()) {
    if (
      !chatIdsSchema.parse(JSON.parse(row.chatIdsJson)).includes(data.chatId) ||
      (data.occurredAt && Date.parse(data.occurredAt) < row.createdAt)
    )
      continue;
    database
      .insert(deliveries)
      .values({
        id: hash(`${row.id}:${eventId}`),
        subscriptionId: row.id,
        eventId,
        body,
        nextAttemptAt: now,
        createdAt: now,
      })
      .onConflictDoNothing()
      .run();
  }
  return eventId;
}
