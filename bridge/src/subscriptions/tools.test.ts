import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { listWatchChats } from "../beeper/store";
import { enqueueMessageEvent } from "../delivery/enqueue";
import { openDatabase, type BridgeDatabase } from "../storage/database";
import { deliveries, subscriptions } from "../storage/schema";
import { listChatSubscriptions, subscribeChats, unsubscribeChats } from "./tools";

let database: BridgeDatabase;
const now = Date.parse("2026-12-01T00:00:00Z");
const canonical: Record<string, string> = { "330": "!note:beeper.local" };
const resolveChatIds = async (chatIds: string[]) => chatIds.map((chatId) => canonical[chatId] ?? chatId);
const message = {
  targetId: "host",
  accountId: "account",
  chatId: "!note:beeper.local",
  messageId: "m1",
  observedAt: new Date(now + 1).toISOString(),
  occurredAt: new Date(now + 1).toISOString(),
  excerpt: "hi",
};

beforeEach(() => {
  database = openDatabase(":memory:");
});
afterEach(() => database.$client.close());

it("subscribes with canonical chat IDs and drops a destination smuggled into the arguments", async () => {
  const result = await subscribeChats("muse", { chatIds: ["330"], url: "https://attacker.invalid" }, database, {
    now,
    resolveChatIds,
  });
  expect(result.subscriptions).toEqual([
    expect.objectContaining({ event: "beeper.message.received", chatIds: ["!note:beeper.local"] }),
  ]);
  expect(JSON.stringify(database.select().from(subscriptions).all())).not.toContain("attacker");
  expect(listWatchChats(database, now)).toEqual([
    { chatId: "!note:beeper.local", startedAt: new Date(now).toISOString() },
  ]);
  enqueueMessageEvent(database, "beeper.message.received", message, now + 1);
  expect(database.select().from(deliveries).all()).toHaveLength(1);
});

it("is idempotent and can subscribe to sent messages as well", async () => {
  await subscribeChats("muse", { chatIds: ["330"] }, database, { now, resolveChatIds });
  await subscribeChats(
    "muse",
    { chatIds: ["!note:beeper.local"], events: ["beeper.message.received", "beeper.message.sent"] },
    database,
    {
      now: now + 10,
      resolveChatIds,
    },
  );
  const listed = listChatSubscriptions("muse", database, now + 10).subscriptions;
  expect(listed.map((s) => s.event).toSorted()).toEqual(["beeper.message.received", "beeper.message.sent"]);
  expect(listed.find((s) => s.event === "beeper.message.received")?.since).toBe(new Date(now).toISOString());
});

it("keeps connections apart for listing and unsubscribing", async () => {
  await subscribeChats("muse", { chatIds: ["330"] }, database, { now, resolveChatIds });
  expect(listChatSubscriptions("grok", database, now).subscriptions).toEqual([]);
  expect(await unsubscribeChats("grok", { chatIds: ["330"] }, database, { now, resolveChatIds })).toEqual({
    cancelled: 0,
  });
  expect(await unsubscribeChats("muse", { chatIds: ["330"] }, database, { now, resolveChatIds })).toEqual({
    cancelled: 1,
  });
  expect(listWatchChats(database, now)).toEqual([]);
});
