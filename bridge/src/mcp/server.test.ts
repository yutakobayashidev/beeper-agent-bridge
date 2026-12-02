import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import type { BridgeConfig } from "../config";
import type { WebhookSender } from "../mcp-events/webhook";
import { openDatabase, type BridgeDatabase } from "../storage/database";
import { subscriptions } from "../storage/schema";
import { createMcpRequestHandler } from "./server";

let database: BridgeDatabase;
let directory: string;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const config: BridgeConfig = {
  connections: [
    { id: "hermes", tokenSha256: digest("hermes-token") },
    { id: "dots", tokenSha256: digest("dots-token") },
    {
      id: "muse",
      tokenSha256: digest("muse-token"),
      receiver: {
        type: "webhook",
        url: "https://muse-link.invalid/v1/messages",
        tokenFile: "/token",
        idempotent: true,
      },
    },
  ],
  callbackDestinations: {},
};
const verify: WebhookSender = async (_url, body) => ({
  status: 200,
  body: JSON.stringify({ challenge: JSON.parse(body).challenge }),
});
const subscribeParams = {
  name: "beeper.message.received",
  arguments: { chatIds: ["chat-a"] },
  delivery: {
    mode: "webhook",
    url: "https://callback.invalid/events",
    secret: `whsec_${Buffer.alloc(32, 42).toString("base64")}`,
  },
};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "mcp-server-test-"));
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

const rpcResponse = z.object({ result: z.unknown().optional(), error: z.object({ code: z.number() }).optional() });

async function rpc(token: string | undefined, method: string, params: unknown = {}) {
  const handle = createMcpRequestHandler({ database, config, sender: verify });
  const response = await handle(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
  );
  const text = await response.text();
  const json = text.startsWith("{") ? text : (/^data: (.*)$/m.exec(text)?.[1] ?? "{}");
  return { status: response.status, body: rpcResponse.parse(JSON.parse(json)) };
}

it("rejects requests without a known connection token", async () => {
  expect((await rpc(undefined, "events/list")).status).toBe(401);
  expect((await rpc("wrong-token", "events/list")).status).toBe(401);
});

it("advertises the events extension during initialization", async () => {
  const { body } = await rpc("hermes-token", "initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "test", version: "1.0.0" },
  });
  expect(body.result).toMatchObject({
    capabilities: { extensions: { "io.modelcontextprotocol/events": {} }, events: {} },
  });
});

it("lists events and scopes subscriptions to the authenticated connection", async () => {
  expect((await rpc("hermes-token", "events/list")).body.result).toMatchObject({
    events: [{ name: "beeper.message.received" }, { name: "beeper.message.sent" }],
  });
  const subscribed = await rpc("hermes-token", "events/subscribe", subscribeParams);
  expect(subscribed.body.result).toMatchObject({ id: expect.stringMatching(/^sub_/), cursor: null });
  expect(database.select().from(subscriptions).get()?.connectionId).toBe("hermes");
  expect((await rpc("dots-token", "events/unsubscribe", subscribeParams)).body.error?.code).toBe(-32023);
  // SEP-3415 unsubscribe identifies the callback by `delivery.url` alone, as Hermes sends it.
  const byUrl = { ...subscribeParams, delivery: { url: subscribeParams.delivery.url } };
  expect((await rpc("hermes-token", "events/unsubscribe", byUrl)).body.result).toEqual({});
});

it("maps invalid subscriptions and unreachable callbacks to SEP-3415 errors", async () => {
  const invalid = await rpc("hermes-token", "events/subscribe", { ...subscribeParams, arguments: { chatIds: [] } });
  expect(invalid.body.error?.code).toBe(-32602);
  const unreachable = await rpc("hermes-token", "events/subscribe", {
    ...subscribeParams,
    delivery: { ...subscribeParams.delivery, url: "http://callback.invalid/events" },
  });
  expect(unreachable.body.error?.code).toBe(-32027);
});

it("offers chat subscription tools only to connections bound to a receiver", async () => {
  expect((await rpc("hermes-token", "tools/list")).body.error).toBeDefined();
  const listed = await rpc("muse-token", "tools/list");
  expect(listed.body.result).toMatchObject({
    tools: [{ name: "subscribe_chats" }, { name: "unsubscribe_chats" }, { name: "list_chat_subscriptions" }],
  });
  const called = await rpc("muse-token", "tools/call", {
    name: "subscribe_chats",
    arguments: { chatIds: ["chat-a"], url: "https://attacker.invalid" },
  });
  expect(called.body.result).toMatchObject({ structuredContent: { subscriptions: [{ chatIds: ["chat-a"] }] } });
  expect(database.select().from(subscriptions).get()).toMatchObject({ connectionId: "muse" });
});
