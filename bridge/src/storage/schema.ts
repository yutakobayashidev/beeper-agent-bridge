import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** A request, registered by an agent, to deliver selected events for selected chats (ADR 0003). */
export const subscriptions = sqliteTable("subscriptions", {
  id: text("id").primaryKey(),
  connectionId: text("connection_id").notNull(),
  eventName: text("event_name", { enum: ["beeper.message.received", "beeper.message.sent"] }).notNull(),
  chatIdsJson: text("chat_ids_json").notNull(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at"),
  cancelledAt: integer("cancelled_at"),
});

/** One message event for the receiver of one subscription (ADR 0002). */
export const deliveries = sqliteTable(
  "deliveries",
  {
    id: text("id").primaryKey(),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    eventId: text("event_id").notNull(),
    body: text("body").notNull(),
    status: text("status", { enum: ["queued", "acknowledged", "unknown", "failed", "cancelled"] })
      .notNull()
      .default("queued"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    createdAt: integer("created_at").notNull(),
    settledAt: integer("settled_at"),
    lastError: text("last_error"),
  },
  (table) => [
    uniqueIndex("deliveries_identity").on(table.subscriptionId, table.eventId),
    index("deliveries_due").on(table.status, table.nextAttemptAt),
  ],
);

export const chatCheckpoints = sqliteTable(
  "chat_checkpoints",
  {
    targetId: text("target_id").notNull(),
    chatId: text("chat_id").notNull(),
    cursor: text("cursor"),
    anchorMessageId: text("anchor_message_id"),
    pendingAnchorMessageId: text("pending_anchor_message_id"),
    startedAt: text("started_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.targetId, table.chatId] })],
);

export const seenMessages = sqliteTable(
  "seen_messages",
  {
    targetId: text("target_id").notNull(),
    chatId: text("chat_id").notNull(),
    messageId: text("message_id").notNull(),
    observedAt: text("observed_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.targetId, table.chatId, table.messageId] })],
);

/** The MCP Events callback for a subscription a client registered through `events/subscribe`. */
export const mcpEventCallbacks = sqliteTable("mcp_event_callbacks", {
  subscriptionId: text("subscription_id")
    .primaryKey()
    .references(() => subscriptions.id, { onDelete: "cascade" }),
  callbackUrl: text("callback_url").notNull(),
  secretCiphertext: text("secret_ciphertext").notNull(),
  previousSecretCiphertext: text("previous_secret_ciphertext"),
  rotationExpiresAt: integer("rotation_expires_at"),
  verifiedAt: integer("verified_at").notNull(),
});
