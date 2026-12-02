import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { defaultMusePrompt, type BridgeConfig, type Receiver } from "../config";
import { CallbackEndpointError, type WebhookSender } from "../mcp-events/webhook";
import { subscribeChats } from "../subscriptions/tools";
import { openDatabase, type BridgeDatabase } from "../storage/database";
import { deliveries } from "../storage/schema";
import { enqueueMessageEvent } from "./enqueue";
import { deliverToReceivers, receiverBody, receiverOutcome } from "./receivers";

let database: BridgeDatabase;
const now = Date.parse("2026-12-01T00:00:00Z");
const idempotent: Receiver = {
  type: "webhook",
  url: "https://muse-link.invalid/v1/messages",
  tokenFile: "/token",
  idempotent: true,
};
const oneShot: Receiver = { ...idempotent, idempotent: false };
const museLink: Receiver = { type: "muse-link", url: "http://127.0.0.1:8788/v1/messages", tokenFile: "/token" };
const config = (receiver: Receiver): BridgeConfig => ({
  connections: [{ id: "muse", tokenSha256: "0".repeat(64), receiver }],
  callbackDestinations: {},
});
const options = (sender: WebhookSender, time = now) => ({ now: time, sender, readToken: () => "receiver-token" });

beforeEach(async () => {
  database = openDatabase(":memory:");
  await subscribeChats("muse", { chatIds: ["chat-a"] }, database, { now });
  enqueueMessageEvent(
    database,
    "beeper.message.received",
    {
      targetId: "host",
      accountId: "account",
      chatId: "chat-a",
      messageId: "m1",
      observedAt: new Date(now + 1).toISOString(),
      occurredAt: new Date(now + 1).toISOString(),
      excerpt: "hi",
    },
    now + 1,
  );
});
afterEach(() => database.$client.close());

it("sends the event with the receiver's bearer token and the event ID as Idempotency-Key", async () => {
  const sender = vi.fn<WebhookSender>().mockResolvedValue({ status: 202, body: "" });
  expect(await deliverToReceivers(database, config(idempotent), options(sender, now + 2))).toEqual({
    attempted: 1,
    delivered: 1,
  });
  const [url, body, headers] = sender.mock.calls[0] ?? [];
  expect(url).toBe(idempotent.url);
  expect(JSON.parse(body ?? "{}")).toMatchObject({ name: "beeper.message.received", data: { chatId: "chat-a" } });
  expect(headers).toMatchObject({
    Authorization: "Bearer receiver-token",
    "Idempotency-Key": expect.stringMatching(/^evt_/),
  });
  expect(database.select().from(deliveries).get()?.status).toBe("acknowledged");
});

it("retries an idempotent receiver after a lost response with the same key", async () => {
  const sender = vi
    .fn<WebhookSender>()
    .mockRejectedValueOnce(new Error("socket hang up"))
    .mockResolvedValue({ status: 202, body: "" });
  await deliverToReceivers(database, config(idempotent), options(sender, now + 2));
  expect(database.select().from(deliveries).get()?.status).toBe("queued");
  await deliverToReceivers(database, config(idempotent), options(sender, now + 10_000));
  expect(sender.mock.calls[0]?.[2]["Idempotency-Key"]).toBe(sender.mock.calls[1]?.[2]["Idempotency-Key"]);
  expect(database.select().from(deliveries).get()?.status).toBe("acknowledged");
});

it("records an unknown outcome for a receiver without deduplication and never resends it", async () => {
  const sender = vi.fn<WebhookSender>().mockRejectedValue(new Error("timeout"));
  await deliverToReceivers(database, config(oneShot), options(sender, now + 2));
  await deliverToReceivers(database, config(oneShot), options(sender, now + 100_000));
  expect(sender).toHaveBeenCalledTimes(1);
  expect(database.select().from(deliveries).get()).toMatchObject({ status: "unknown", lastError: "transport_error" });
});

it.each([
  [idempotent, { status: 400 }, "failed"],
  [idempotent, { status: 503 }, "queued"],
  [oneShot, { status: 503 }, "unknown"],
  [oneShot, { status: 429 }, "queued"],
  [oneShot, new CallbackEndpointError("invalid_address"), "failed"],
] as const)("maps %o and %o to %s", (receiver, result, status) => {
  expect(receiverOutcome(receiver, result, 1).status).toBe(status);
});

it("fails a delivery without sending when the token file is unreadable", async () => {
  const sender = vi.fn<WebhookSender>();
  await deliverToReceivers(database, config(idempotent), {
    now: now + 2,
    sender,
    readToken: () => {
      throw new Error("ENOENT");
    },
  });
  expect(sender).not.toHaveBeenCalled();
  expect(database.select().from(deliveries).get()).toMatchObject({ status: "failed", lastError: "token_unavailable" });
});

it("sends muse-link the prompt and the event as text, and retries it like an idempotent receiver", async () => {
  const sender = vi.fn<WebhookSender>().mockResolvedValue({ status: 202, body: "" });
  await deliverToReceivers(database, config(museLink), options(sender, now + 2));
  const { text } = z.object({ text: z.string() }).parse(JSON.parse(sender.mock.calls[0]?.[1] ?? "{}"));
  expect(text.startsWith(`${defaultMusePrompt}\n{`)).toBe(true);
  expect(JSON.parse(text.slice(defaultMusePrompt.length + 1))).toMatchObject({ data: { excerpt: "hi" } });

  const custom = receiverBody({ ...museLink, prompt: "Reply to every message." }, "{}");
  expect(JSON.parse(custom)).toEqual({ text: "Reply to every message.\n{}" });
  expect(receiverOutcome(museLink, new Error("reset"), 1)).toEqual({ status: "queued", error: "transport_error" });
});
