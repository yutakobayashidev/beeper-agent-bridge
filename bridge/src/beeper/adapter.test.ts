import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import { createBeeperAdapter, UnknownChatError } from "./adapter";

let server: Server | undefined;
afterEach(async () => {
  await new Promise((resolve) => server?.close(resolve) ?? resolve(undefined));
  server = undefined;
});

async function listen(handler?: Parameters<typeof createServer>[1]) {
  const started = createServer(handler);
  server = started;
  await new Promise<void>((resolve) => started.listen(0, "127.0.0.1", resolve));
  const address = started.address();
  if (!address || typeof address === "string") throw new Error("Test server has no TCP address.");
  return { apiUrl: `http://127.0.0.1:${address.port}`, server: started };
}

function text(data: RawData) {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  return new TextDecoder().decode(data);
}

const page = {
  items: [
    {
      id: "message-one",
      chatID: "chat-one",
      accountID: "account-one",
      timestamp: "2026-10-08T00:01:00.000Z",
      text: "<p>Hello</p>",
      isSender: false,
    },
  ],
  hasMore: false,
  oldestCursor: null,
  newestCursor: null,
};

it("reads a message page with the token and an opaque cursor", async () => {
  const requests: IncomingMessage[] = [];
  const { apiUrl } = await listen((request, response) => {
    requests.push(request);
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(page));
  });
  const adapter = createBeeperAdapter({ apiUrl, token: "secret", targetId: "test-host" });
  const result = await adapter.readMessages("chat/one", "opaque", "before");
  expect(result.items[0]?.text).toBe("Hello");
  expect(requests[0]?.url).toBe("/v1/chats/chat%2Fone/messages?cursor=opaque&direction=before");
  expect(requests[0]?.headers.authorization).toBe("Bearer secret");
});

it("resolves a local chat ID to the canonical ID and rejects unknown chats", async () => {
  const { apiUrl } = await listen((request, response) => {
    if (request.url === "/v1/chats/330") {
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify({ id: "!canonical:beeper.local", localChatID: "330" }));
    } else {
      response.statusCode = 404;
      response.end();
    }
  });
  const adapter = createBeeperAdapter({ apiUrl, token: "secret" });
  expect(await adapter.resolveChatId("330")).toBe("!canonical:beeper.local");
  await expect(adapter.resolveChatId("missing")).rejects.toBeInstanceOf(UnknownChatError);
});

it("reports HTTP failures without the chat ID", async () => {
  const { apiUrl } = await listen((_request, response) => {
    response.statusCode = 401;
    response.end();
  });
  const adapter = createBeeperAdapter({ apiUrl, token: "secret" });
  await expect(adapter.readMessages("private-chat")).rejects.toThrow("Beeper read failed with HTTP 401.");
  await expect(adapter.readMessages("private-chat")).rejects.not.toThrow(/private-chat/);
});

it("reads the token from BEEPER_TOKEN_FILE", async () => {
  const directory = mkdtempSync(join(tmpdir(), "beeper-token-"));
  writeFileSync(join(directory, "token"), "from-file\n");
  vi.stubEnv("BEEPER_TOKEN_FILE", join(directory, "token"));
  const requests: IncomingMessage[] = [];
  const { apiUrl } = await listen((request, response) => {
    requests.push(request);
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(page));
  });
  await createBeeperAdapter({ apiUrl }).readMessages("chat-one");
  expect(requests[0]?.headers.authorization).toBe("Bearer from-file");
  vi.unstubAllEnvs();
});

it("requires a token", () => {
  vi.stubEnv("BEEPER_TOKEN", "");
  expect(() => createBeeperAdapter({ apiUrl: "http://127.0.0.1:1" })).toThrow("BEEPER_TOKEN");
  vi.unstubAllEnvs();
});

async function socketServer() {
  const { apiUrl, server: http } = await listen();
  const sockets = new WebSocketServer({ server: http, path: "/v1/ws" });
  const connected = new Promise<{ socket: WebSocket; request: IncomingMessage; subscribe: Promise<unknown> }>(
    (resolve) =>
      sockets.on("connection", (socket, request) =>
        resolve({
          socket,
          request,
          subscribe: new Promise((ready) => socket.once("message", (data) => ready(JSON.parse(text(data))))),
        }),
      ),
  );
  return { apiUrl, connected, sockets };
}

it("subscribes the socket to the selected chats and wakes on message changes only", async () => {
  const { apiUrl, connected, sockets } = await socketServer();
  const onChange = vi.fn<() => void>();
  const onClose = vi.fn<() => void>();
  const stop = createBeeperAdapter({ apiUrl, token: "secret" }).watch(["chat-one", "chat-two"], onChange, onClose);
  const { socket, request, subscribe } = await connected;
  expect(request.headers.authorization).toBe("Bearer secret");
  expect(await subscribe).toEqual({ type: "subscriptions.set", requestID: "watch", chatIDs: ["chat-one", "chat-two"] });
  socket.send(JSON.stringify({ type: "subscriptions.updated", requestID: "watch", chatIDs: ["chat-one"] }));
  socket.send(JSON.stringify({ type: "chat.upserted", chatID: "chat-one", ids: ["chat-one"] }));
  socket.send(JSON.stringify({ type: "message.upserted", chatID: "chat-one", ids: ["m1"] }));
  await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
  stop();
  sockets.close();
  expect(onClose).not.toHaveBeenCalled();
});

it("reports a dropped socket so the listener can reconnect", async () => {
  const { apiUrl, connected, sockets } = await socketServer();
  const onClose = vi.fn<() => void>();
  createBeeperAdapter({ apiUrl, token: "secret" }).watch(["chat-one"], vi.fn<() => void>(), onClose);
  const { socket } = await connected;
  socket.terminate();
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  sockets.close();
});
