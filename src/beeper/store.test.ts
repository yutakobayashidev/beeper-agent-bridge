import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { BeeperAdapter } from "./adapter";
import { reconcileBeeperChat, type BeeperObservedMessage } from "./listener";
import { createBeeperListenerStore, listWatchChats } from "./store";
import { openDatabase, type BridgeDatabase } from "../storage/database";
import { deliveries, seenMessages, subscriptions } from "../storage/schema";

let database: BridgeDatabase;
const now = new Date().toISOString();
const created = Date.parse(now) - 1000;

function subscribe(
  id: string,
  options: {
    eventName?: "beeper.message.received" | "beeper.message.sent";
    chatIds?: string[];
    createdAt?: number;
  } = {},
) {
  database
    .insert(subscriptions)
    .values({
      id,
      connectionId: "connection-one",
      eventName: options.eventName ?? "beeper.message.received",
      chatIdsJson: JSON.stringify(options.chatIds ?? ["chat-one"]),
      createdAt: options.createdAt ?? created,
    })
    .run();
}

function observed(overrides: Partial<BeeperObservedMessage> = {}): BeeperObservedMessage {
  return {
    eventName: "beeper.message.received",
    targetId: "test-host",
    accountId: "account-one",
    chatId: "chat-one",
    messageId: "message-one",
    observedAt: now,
    occurredAt: now,
    excerpt: "Please review",
    ...overrides,
  };
}

function commit(messages: BeeperObservedMessage[], chatId = "chat-one") {
  createBeeperListenerStore(database).commitPage({
    targetId: "test-host",
    chatId,
    checkpoint: { cursor: null, anchorMessageId: "message-one", pendingAnchorMessageId: null, startedAt: now },
    messages,
  });
}

beforeEach(() => {
  database = openDatabase(":memory:");
  subscribe("sub-one");
});
afterEach(() => database.$client.close());

it("persists deduplication with deliveries and the checkpoint across listener recreation", () => {
  commit([observed()]);
  commit([observed()]);
  expect(createBeeperListenerStore(database).getCheckpoint("test-host", "chat-one")).toMatchObject({
    anchorMessageId: "message-one",
  });
  expect(database.select().from(seenMessages).all()).toHaveLength(1);
  expect(database.select().from(deliveries).all()).toHaveLength(1);
});

it("rolls back seen messages and the checkpoint when event validation fails", () => {
  expect(() => commit([observed(), observed({ messageId: "bad", excerpt: "x".repeat(1001) })])).toThrow(/Too big/);
  expect(createBeeperListenerStore(database).getCheckpoint("test-host", "chat-one")).toBeUndefined();
  expect(database.select().from(seenMessages).all()).toHaveLength(0);
  expect(database.select().from(deliveries).all()).toHaveLength(0);
});

it("queues one delivery per matching subscription with a shared event ID", () => {
  subscribe("sub-two");
  subscribe("sub-other-chat", { chatIds: ["chat-two"] });
  commit([observed()]);
  const rows = database.select().from(deliveries).all();
  expect(rows.map((row) => row.subscriptionId).toSorted()).toEqual(["sub-one", "sub-two"]);
  expect(new Set(rows.map((row) => row.eventId)).size).toBe(1);
  expect(JSON.parse(rows[0]?.body ?? "{}")).toMatchObject({
    name: "beeper.message.received",
    data: { chatId: "chat-one", messageId: "message-one" },
  });
});

it("keeps delivering to one subscription after another on the same chat is cancelled", () => {
  subscribe("sub-two");
  database.update(subscriptions).set({ cancelledAt: Date.now() }).where(eq(subscriptions.id, "sub-one")).run();
  commit([observed()]);
  expect(
    database
      .select()
      .from(deliveries)
      .all()
      .map((row) => row.subscriptionId),
  ).toEqual(["sub-two"]);
});

it("does not deliver to expired subscriptions or for messages that predate the subscription", () => {
  database
    .update(subscriptions)
    .set({ expiresAt: Date.now() - 1 })
    .where(eq(subscriptions.id, "sub-one"))
    .run();
  subscribe("sub-late", { createdAt: Date.parse(now) + 1000 });
  commit([observed()]);
  expect(database.select().from(deliveries).all()).toHaveLength(0);
});

it("watches the union of active chats from each chat's earliest subscription", () => {
  subscribe("sub-two", { chatIds: ["chat-one", "chat-two"], createdAt: created - 5000 });
  subscribe("sub-cancelled", { chatIds: ["chat-three"] });
  database.update(subscriptions).set({ cancelledAt: Date.now() }).where(eq(subscriptions.id, "sub-cancelled")).run();
  expect(listWatchChats(database)).toEqual([
    { chatId: "chat-one", startedAt: new Date(created - 5000).toISOString() },
    { chatId: "chat-two", startedAt: new Date(created - 5000).toISOString() },
  ]);
  database.update(subscriptions).set({ cancelledAt: Date.now() }).run();
  expect(listWatchChats(database)).toEqual([]);
});

it("deduplicates outgoing observations across listener recreation", () => {
  subscribe("sub-sent", { eventName: "beeper.message.sent" });
  commit([observed({ eventName: "beeper.message.sent" })]);
  commit([observed({ eventName: "beeper.message.sent" })]);
  expect(database.select().from(seenMessages).all()).toHaveLength(1);
  const rows = database.select().from(deliveries).all();
  expect(rows.map((row) => row.subscriptionId)).toEqual(["sub-sent"]);
});

it("observes new outgoing messages after adding a sent subscription to an already watched chat", async () => {
  const old = {
    id: "previous-outgoing",
    chatID: "chat-one",
    accountID: "account-one",
    timestamp: new Date(Date.parse(now) - 800).toISOString(),
    isSender: true,
    text: "Older reply",
  };
  const readMessages = vi
    .fn<BeeperAdapter["readMessages"]>()
    .mockResolvedValue({ items: [old], hasMore: false, oldestCursor: null, newestCursor: null });
  const adapter: BeeperAdapter = { targetId: "test-host", readMessages, watch: vi.fn<BeeperAdapter["watch"]>() };
  const scope = { chatId: "chat-one", startedAt: new Date(created).toISOString() };
  const store = createBeeperListenerStore(database);
  await reconcileBeeperChat(adapter, store, scope);
  expect(database.select().from(deliveries).all()).toHaveLength(0);
  subscribe("sub-sent", { eventName: "beeper.message.sent", createdAt: Date.parse(now) - 500 });
  readMessages.mockResolvedValue({
    items: [{ ...old, id: "new-outgoing", timestamp: now }, old],
    hasMore: false,
    oldestCursor: null,
    newestCursor: null,
  });
  await reconcileBeeperChat(adapter, store, scope);
  await reconcileBeeperChat(adapter, createBeeperListenerStore(database), scope);
  const rows = database.select().from(deliveries).all();
  expect(rows).toHaveLength(1);
  expect(JSON.parse(rows[0]?.body ?? "{}")).toMatchObject({
    name: "beeper.message.sent",
    data: { messageId: "new-outgoing" },
  });
});

it("keeps an incoming-only subscription quiet when the agent replies in the chat", () => {
  commit([observed({ eventName: "beeper.message.sent", messageId: "agent-reply" })]);
  expect(database.select().from(seenMessages).all()).toHaveLength(1);
  expect(database.select().from(deliveries).all()).toHaveLength(0);
});
