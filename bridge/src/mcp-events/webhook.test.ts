import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

type Lookup = (host: string, options: object, callback: (error: null, address: string, family: number) => void) => void;
type FakeRequest = (
  url: URL,
  options: { agent: boolean; family: number; lookup: Lookup },
  callback: (response: EventEmitter & { statusCode: number }) => void,
) => EventEmitter;
const mocks = vi.hoisted(() => ({
  lookup: vi.fn<(host: string, options: { all: true }) => Promise<{ address: string; family: number }[]>>(),
  https: vi.fn<FakeRequest>(),
  http: vi.fn<FakeRequest>(),
}));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup, default: { lookup: mocks.lookup } }));
vi.mock("node:https", () => ({ request: mocks.https, default: { request: mocks.https } }));
vi.mock("node:http", () => ({ request: mocks.http, default: { request: mocks.http } }));
import { createWebhookSender } from "./webhook";

function respond(status: number, expectedHost: string, expectedAddress: string, family: number): FakeRequest {
  return (url, options, callback) => {
    expect(url.hostname).toBe(expectedHost);
    expect(options.agent).toBe(false);
    const resolved = vi.fn<(error: null, address: string, family: number) => void>();
    options.lookup(expectedHost, {}, resolved);
    expect(resolved).toHaveBeenCalledWith(null, expectedAddress, family);
    const response = Object.assign(new EventEmitter(), { statusCode: status });
    callback(response);
    queueMicrotask(() => response.emit("end"));
    return Object.assign(new EventEmitter(), { end: () => {} });
  };
}

beforeEach(() => vi.clearAllMocks());

describe("callback address validation", () => {
  it.each([
    ["https://receiver.invalid", "100.91.91.87"],
    ["https://receiver.invalid", "fd7a:115c:a1e0::b901:5b83"],
    ["https://receiver.invalid", "10.0.0.5"],
    ["https://receiver.invalid", "192.168.1.20"],
  ])("allows an operator-pinned private receiver %s at %s", async (origin, address) => {
    const family = address.includes(":") ? 6 : 4;
    mocks.lookup.mockResolvedValue([{ address, family }]);
    mocks.https.mockImplementation(respond(200, "receiver.invalid", address, family));
    const send = createWebhookSender({ [origin]: [address] });
    await expect(send(`${origin}/webhooks/test`, "{}", {})).resolves.toEqual({ status: 200, body: "" });
  });
  it("sends plain HTTP to an operator-listed origin on a container network", async () => {
    mocks.lookup.mockResolvedValue([{ address: "172.20.0.3", family: 4 }]);
    mocks.http.mockImplementation(respond(200, "hermes", "172.20.0.3", 4));
    const send = createWebhookSender({ "http://hermes:8644": ["172.20.0.3"] });
    await expect(send("http://hermes:8644/webhooks/test", "{}", {})).resolves.toEqual({ status: 200, body: "" });
    expect(mocks.https).not.toHaveBeenCalled();
  });
  it.each([
    ["https://other.invalid/webhooks/test", "100.91.91.87"],
    ["https://receiver.invalid/webhooks/test", "100.91.91.88"],
    ["https://receiver.invalid.evil.invalid/webhooks/test", "100.91.91.87"],
  ])("rejects a receiver outside the origin/IP pair: %s %s", async (url, address) => {
    mocks.lookup.mockResolvedValue([{ address, family: 4 }]);
    const send = createWebhookSender({ "https://receiver.invalid": ["100.91.91.87"] });
    await expect(send(url, "{}", {})).rejects.toMatchObject({ reason: "invalid_address" });
    expect(mocks.https).not.toHaveBeenCalled();
  });
  it.each(["127.0.0.1", "169.254.169.254", "::1", "fe80::1"])(
    "never permits loopback or link-local %s even when listed",
    async (address) => {
      mocks.lookup.mockResolvedValue([{ address, family: address.includes(":") ? 6 : 4 }]);
      const send = createWebhookSender({ "https://receiver.invalid": [address] });
      await expect(send("https://receiver.invalid/webhooks/test", "{}", {})).rejects.toMatchObject({
        reason: "invalid_address",
      });
      expect(mocks.https).not.toHaveBeenCalled();
    },
  );
  it("rejects DNS rebinding away from a pinned destination", async () => {
    mocks.lookup.mockResolvedValue([
      { address: "100.91.91.87", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]);
    const send = createWebhookSender({ "https://receiver.invalid": ["100.91.91.87"] });
    await expect(send("https://receiver.invalid/webhooks/test", "{}", {})).rejects.toMatchObject({
      reason: "invalid_address",
    });
    expect(mocks.https).not.toHaveBeenCalled();
  });
  it("blocks an unlisted hostname resolving to an internal address before opening any socket", async () => {
    mocks.lookup.mockResolvedValue([{ address: "10.0.0.1", family: 4 }]);
    await expect(createWebhookSender()("https://receiver.invalid/events", "{}", {})).rejects.toMatchObject({
      reason: "invalid_address",
    });
    expect(mocks.https).not.toHaveBeenCalled();
  });
  it("rejects mixed public and private DNS answers", async () => {
    mocks.lookup.mockResolvedValue([
      { address: "8.8.8.8", family: 4 },
      { address: "::1", family: 6 },
    ]);
    await expect(createWebhookSender()("https://receiver.invalid/events", "{}", {})).rejects.toMatchObject({
      reason: "invalid_address",
    });
  });
  it("pins validated DNS while retaining the TLS hostname, and does not follow redirects", async () => {
    mocks.lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    mocks.https.mockImplementation(respond(302, "receiver.invalid", "8.8.8.8", 4));
    await expect(createWebhookSender()("https://receiver.invalid/events", "{}", {})).resolves.toEqual({
      status: 302,
      body: "",
    });
    expect(mocks.lookup).toHaveBeenCalledTimes(1);
    expect(mocks.https).toHaveBeenCalledTimes(1);
  });
});

describe("operator-configured receivers", () => {
  it("reaches an operator-listed receiver on loopback", async () => {
    mocks.http.mockImplementation(respond(202, "127.0.0.1", "127.0.0.1", 4));
    const send = createWebhookSender({}, { operatorUrls: ["http://127.0.0.1:8788/v1/messages"] });
    await expect(send("http://127.0.0.1:8788/v1/messages", "{}", {})).resolves.toEqual({ status: 202, body: "" });
  });
  it("keeps the destination rules for any other URL", async () => {
    const send = createWebhookSender({}, { operatorUrls: ["http://127.0.0.1:8788/v1/messages"] });
    await expect(send("http://127.0.0.1:8788/other", "{}", {})).rejects.toMatchObject({ reason: "invalid_url" });
    await expect(send("https://127.0.0.1/v1/messages", "{}", {})).rejects.toMatchObject({ reason: "invalid_address" });
    expect(mocks.http).not.toHaveBeenCalled();
  });
});
