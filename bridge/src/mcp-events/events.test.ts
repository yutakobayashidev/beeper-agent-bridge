import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { listWatchChats } from "../beeper/store";
import { enqueueMessageEvent } from "../delivery/enqueue";
import { openDatabase, type BridgeDatabase } from "../storage/database";
import { deliveries, mcpEventCallbacks, subscriptions } from "../storage/schema";
import { deliverMcpEvents, listMcpEvents, subscribeMcpEvent, unsubscribeMcpEvent } from "./events";
import { callbackUrl, isPublicAddress, webhookHeaders, type WebhookSender } from "./webhook";

let database: BridgeDatabase;
let directory: string;
const now = Date.parse("2026-10-07T12:00:00Z");
const iso = (time: number) => new Date(time).toISOString();
const secret = `whsec_${Buffer.alloc(32, 42).toString("base64")}`;
const input = {
  name: "beeper.message.received",
  arguments: { chatIds: ["chat-b", "chat-a"] },
  delivery: { mode: "webhook", url: "https://callback.invalid/events", secret },
};
const message = {
  targetId: "target",
  accountId: "account",
  chatId: "chat-a",
  messageId: "message",
  observedAt: iso(now + 1),
  excerpt: "Please review the document",
};
const verify: WebhookSender = async (_url, body) => ({
  status: 200,
  body: JSON.stringify({ challenge: JSON.parse(body).challenge }),
});
const subscribe = (connectionId: string, params: unknown, time = now, sender = verify) =>
  subscribeMcpEvent(connectionId, params, database, { now: time, sender });
const enqueue = (
  overrides: Partial<typeof message & { occurredAt: string }> = {},
  name: "beeper.message.received" | "beeper.message.sent" = "beeper.message.received",
  time = now,
) => enqueueMessageEvent(database, name, { ...message, ...overrides }, time);

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "mcp-events-test-"));
  const key = join(directory, "key");
  writeFileSync(key, randomBytes(32).toString("base64"), { mode: 0o600 });
  vi.stubEnv("BRIDGE_CREDENTIAL_KEY_FILE", key);
  database = openDatabase(":memory:");
});
afterEach(() => {
  database.$client.close();
  rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe("persistent MCP event subscriptions", () => {
  it("lists both message events with their filter and payload schemas", () => {
    expect(listMcpEvents().events.map((event) => event.name)).toEqual([
      "beeper.message.received",
      "beeper.message.sent",
    ]);
  });
  it("verifies before saving, canonicalizes filters and encrypts secrets", async () => {
    const first = await subscribe("hermes", input);
    const refreshed = await subscribe(
      "hermes",
      { ...input, arguments: { chatIds: ["chat-a", "chat-b", "chat-a"] } },
      now + 1000,
      vi.fn<WebhookSender>(),
    );
    expect(refreshed.id).toBe(first.id);
    expect(database.select().from(subscriptions).all()).toHaveLength(1);
    expect(database.select().from(mcpEventCallbacks).get()?.secretCiphertext).not.toContain(secret);
    expect(listWatchChats(database, now)).toEqual([
      { chatId: "chat-a", startedAt: iso(now) },
      { chatId: "chat-b", startedAt: iso(now) },
    ]);
  });
  it("keeps subscriptions from different connections apart", async () => {
    const hermes = await subscribe("hermes", input);
    const dots = await subscribe("dots", input);
    expect(dots.id).not.toBe(hermes.id);
    await unsubscribeMcpEvent("dots", input, database, { now });
    enqueue();
    expect(
      database
        .select()
        .from(deliveries)
        .all()
        .map((row) => row.subscriptionId),
    ).toEqual([hermes.id]);
  });
  it("stores canonical chat IDs so local IDs from Beeper MCP match messages", async () => {
    const canonical: Record<string, string> = {
      "330": "!canonical-a:beeper.local",
      "chat-b": "!canonical-b:beeper.local",
    };
    const resolveChatIds = async (chatIds: string[]) => chatIds.map((chatId) => canonical[chatId] ?? chatId);
    const local = { ...input, arguments: { chatIds: ["330", "chat-b"] } };
    const subscribed = await subscribeMcpEvent("hermes", local, database, { now, sender: verify, resolveChatIds });
    const byCanonical = await subscribeMcpEvent(
      "hermes",
      { ...input, arguments: { chatIds: ["!canonical-a:beeper.local", "!canonical-b:beeper.local"] } },
      database,
      { now, sender: vi.fn<WebhookSender>(), resolveChatIds },
    );
    expect(byCanonical.id).toBe(subscribed.id);
    enqueue({ chatId: "!canonical-a:beeper.local" });
    expect(database.select().from(deliveries).all()).toHaveLength(1);
    await unsubscribeMcpEvent("hermes", local, database, { now, resolveChatIds });
    expect(listWatchChats(database, now)).toEqual([]);
  });
  it("rejects invalid verification without activating a subscription", async () => {
    await expect(
      subscribe("hermes", input, now, async () => ({ status: 200, body: '{"challenge":"wrong"}' })),
    ).rejects.toMatchObject({ code: -32027, reason: "challenge_failed" });
    expect(listWatchChats(database, now)).toEqual([]);
  });
  it("honors expiry and unsubscribe cancels outstanding deliveries", async () => {
    await subscribe("hermes", { ...input, ttlMs: 1000 });
    enqueue();
    expect(listWatchChats(database, now + 1001)).toEqual([]);
    await unsubscribeMcpEvent("hermes", input, database, { now });
    expect(
      database
        .select()
        .from(deliveries)
        .all()
        .map((row) => row.status),
    ).toEqual(["cancelled"]);
  });
  it("reports NotFound when unsubscribing without a matching subscription", async () => {
    await expect(unsubscribeMcpEvent("hermes", input, database, { now })).rejects.toMatchObject({ code: -32023 });
    await subscribe("hermes", input);
    await expect(unsubscribeMcpEvent("dots", input, database, { now })).rejects.toMatchObject({ code: -32023 });
  });
  it("deduplicates message replay, excludes other chats, retries stable IDs and rotates signatures", async () => {
    await subscribe("hermes", input);
    enqueue();
    enqueue();
    enqueue({ chatId: "other" });
    expect(database.select().from(deliveries).all()).toHaveLength(1);
    const sender = vi
      .fn<WebhookSender>()
      .mockResolvedValueOnce({ status: 503, body: "" })
      .mockResolvedValue({ status: 200, body: "" });
    expect(await deliverMcpEvents(database, { now, sender })).toEqual({ attempted: 1, delivered: 0 });
    await subscribe(
      "hermes",
      { ...input, delivery: { ...input.delivery, secret: `whsec_${Buffer.alloc(32, 5).toString("base64")}` } },
      now + 1000,
    );
    expect(await deliverMcpEvents(database, { now: now + 5000, sender })).toEqual({ attempted: 1, delivered: 1 });
    expect(sender.mock.calls[0]?.[1]).toBe(sender.mock.calls[1]?.[1]);
    expect(JSON.parse(sender.mock.calls[1]?.[1] ?? "{}")).toMatchObject({
      name: "beeper.message.received",
      data: { chatId: "chat-a" },
      cursor: null,
    });
    expect(sender.mock.calls[1]?.[2]["webhook-signature"]?.split(" ")).toHaveLength(2);
    expect(database.select().from(deliveries).get()?.status).toBe("acknowledged");
  });
  it.each([410, 413, 400])("does not retry permanent HTTP %i failures", async (status) => {
    await subscribe("hermes", input);
    enqueue();
    const sender = vi.fn<WebhookSender>().mockResolvedValue({ status, body: "" });
    await deliverMcpEvents(database, { now, sender });
    expect(await deliverMcpEvents(database, { now: now + 100000, sender })).toEqual({ attempted: 0, delivered: 0 });
    expect(sender).toHaveBeenCalledTimes(1);
    expect(database.select().from(deliveries).get()).toMatchObject({ status: "failed", lastError: `http_${status}` });
  });
  it("does not enqueue messages predating the subscription", async () => {
    await subscribe("hermes", input);
    enqueue({ occurredAt: iso(now - 1) });
    expect(database.select().from(deliveries).all()).toEqual([]);
  });
});

describe("delivery recovery", () => {
  it("stops between callbacks on shutdown and leaves remaining events queued", async () => {
    await subscribe("hermes", input);
    enqueue();
    enqueue({ messageId: "second" });
    const controller = new AbortController();
    const sender = vi.fn<WebhookSender>().mockImplementation(async () => {
      controller.abort();
      return { status: 200, body: "" };
    });
    expect(await deliverMcpEvents(database, { now, sender, signal: controller.signal })).toEqual({
      attempted: 1,
      delivered: 1,
    });
    const queued = database
      .select()
      .from(deliveries)
      .all()
      .filter((row) => row.status === "queued");
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ attempts: 0, nextAttemptAt: now });
  });
  it("rejects invalid signing secrets as input validation without contacting the callback", async () => {
    const sender = vi.fn<WebhookSender>();
    await expect(
      subscribe("hermes", { ...input, delivery: { ...input.delivery, secret: "invalid-private-secret" } }, now, sender),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(sender).not.toHaveBeenCalled();
    expect(database.select().from(subscriptions).all()).toEqual([]);
  });
  it("retains subscriptions and pending events across a database reopen", async () => {
    database.$client.close();
    const path = join(directory, "bridge.sqlite");
    database = openDatabase(path);
    await subscribe("hermes", input);
    enqueue();
    database.$client.close();
    database = openDatabase(path);
    const sender = vi.fn<WebhookSender>().mockResolvedValue({ status: 200, body: "" });
    expect(await deliverMcpEvents(database, { now, sender })).toEqual({ attempted: 1, delivered: 1 });
    expect(listWatchChats(database, now)).toHaveLength(2);
  });
  it("stops retrying after eight transient failures", async () => {
    await subscribe("hermes", input);
    enqueue();
    const sender = vi.fn<WebhookSender>().mockResolvedValue({ status: 503, body: "" });
    for (let attempt = 0; attempt < 9; attempt++)
      await deliverMcpEvents(database, { now: now + attempt * 3_600_000, sender });
    expect(sender).toHaveBeenCalledTimes(8);
    expect(database.select().from(deliveries).get()).toMatchObject({
      attempts: 8,
      status: "failed",
      lastError: "http_503",
      settledAt: now + 7 * 3_600_000,
    });
  });
  it("does not revive pre-expiry deliveries when a subscription is recreated", async () => {
    await subscribe("hermes", { ...input, ttlMs: 1000 });
    enqueue();
    await subscribe("hermes", input, now + 2000);
    const sender = vi.fn<WebhookSender>();
    await deliverMcpEvents(database, { now: now + 2000, sender });
    expect(sender).not.toHaveBeenCalled();
  });
});

it("requires a separate outgoing subscription and preserves incoming subscriptions", async () => {
  const received = await subscribe("hermes", input);
  enqueue({}, "beeper.message.sent");
  expect(database.select().from(deliveries).all()).toHaveLength(0);
  const sentInput = { ...input, name: "beeper.message.sent", arguments: { chatIds: ["chat-a"] } };
  const sent = await subscribe("hermes", sentInput, now + 10);
  expect(sent.id).not.toBe(received.id);
  const fresh = { occurredAt: iso(now + 11) };
  enqueue(fresh, "beeper.message.sent", now + 11);
  enqueue(fresh, "beeper.message.sent", now + 11);
  enqueue({ ...fresh, chatId: "chat-b" }, "beeper.message.sent", now + 11);
  enqueue({ messageId: "old", occurredAt: iso(now + 9) }, "beeper.message.sent", now + 11);
  enqueue({ ...fresh, messageId: "incoming" }, "beeper.message.received", now + 11);
  const rows = database.select().from(deliveries).all();
  expect(rows).toHaveLength(2);
  expect(rows.find((row) => row.subscriptionId === sent.id)?.body).toContain('"name":"beeper.message.sent"');
  expect(rows.find((row) => row.subscriptionId === received.id)?.body).toContain('"name":"beeper.message.received"');
  await unsubscribeMcpEvent("hermes", input, database, { now: now + 11 });
  expect(listWatchChats(database, now + 11)).toEqual([{ chatId: "chat-a", startedAt: iso(now + 10) }]);
  await unsubscribeMcpEvent("hermes", sentInput, database, { now: now + 11 });
  expect(listWatchChats(database, now + 11)).toEqual([]);
});

describe("signed delivery", () => {
  it("signs exact bytes using Standard Webhooks HMAC framing", () => {
    const headers = webhookHeaders("evt_1", "sub_1", '{"a":1}', [secret], now);
    const expected = createHmac("sha256", Buffer.alloc(32, 42))
      .update(`evt_1.${Math.floor(now / 1000)}.{"a":1}`)
      .digest("base64");
    expect(headers["webhook-signature"]).toBe(`v1,${expected}`);
  });
  it.each([
    "127.0.0.1",
    "10.1.1.1",
    "100.91.91.87",
    "169.254.169.254",
    "192.168.1.1",
    "198.18.0.1",
    "203.0.113.1",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "2001:db8::1",
    "2002:7f00:1::",
    "3fff::1",
  ])("blocks non-public address %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
  it.each(["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"])("permits global address %s", (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });
  it.each([
    "http://callback.invalid",
    "https://user:pass@callback.invalid",
    "https://callback.invalid:8443",
    "https://callback.invalid/#secret",
  ])("rejects invalid callback %s", (url) => {
    expect(() => callbackUrl(url)).toThrow("Webhook callback could not be verified or reached.");
  });
  it("accepts plain HTTP or another port only for an operator-listed origin", () => {
    const destinations = { "http://hermes:8644": ["172.20.0.3"] };
    expect(callbackUrl("http://hermes:8644/webhooks/x", destinations).href).toBe("http://hermes:8644/webhooks/x");
    expect(() => callbackUrl("http://other:8644/webhooks/x", destinations)).toThrow();
  });
});
