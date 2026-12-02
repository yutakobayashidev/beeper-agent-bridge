import { createHash, timingSafeEqual } from "node:crypto";
import { createMcpHandler, ProtocolError, Server } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { BridgeConfig } from "../config";
import {
  identitySchema,
  listMcpEvents,
  subscribeMcpEvent,
  SubscriptionNotFoundError,
  type ChatIdResolver,
  subscriptionSchema,
  unsubscribeMcpEvent,
} from "../mcp-events/events";
import { CallbackEndpointError, type WebhookSender } from "../mcp-events/webhook";
import { UnknownChatError } from "../beeper/adapter";
import { chatSubscriptionInput, listChatSubscriptions, subscribeChats, unsubscribeChats } from "../subscriptions/tools";
import type { BridgeDatabase } from "../storage/database";

// SEP-3415 declares Events under `extensions`. Clients built on the earlier design sketch read a
// top-level `events` key, so advertise both. A variable avoids the literal excess-property check.
const capabilities = { extensions: { "io.modelcontextprotocol/events": {} }, events: {} };

export type McpDependencies = {
  database: BridgeDatabase;
  config: BridgeConfig;
  sender: WebhookSender;
  resolveChatIds?: ChatIdResolver;
};

/** Resolve the agent connection from its bearer token (ADR 0003). */
export function authenticate(request: Request, config: BridgeConfig) {
  const match = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "");
  if (!match?.[1]) return undefined;
  const digest = createHash("sha256").update(match[1]).digest();
  return config.connections.find((connection) => timingSafeEqual(digest, Buffer.from(connection.tokenSha256, "hex")))
    ?.id;
}

// MCP tool schemas are plain JSON objects; round-trip through JSON so the type matches the SDK's.
const objectSchema = z.object({ type: z.literal("object") }).loose();
const chatSubscriptionSchema = objectSchema.parse(
  JSON.parse(JSON.stringify(z.toJSONSchema(chatSubscriptionInput, { io: "input" }))),
);
const chatTools = [
  {
    name: "subscribe_chats",
    description:
      "Deliver new Beeper messages in these chats to this agent's configured trigger. Find chat IDs with Beeper MCP. The destination is fixed by the bridge operator and cannot be set here.",
    inputSchema: chatSubscriptionSchema,
  },
  {
    name: "unsubscribe_chats",
    description: "Stop deliveries for exactly these chats and events, as previously subscribed.",
    inputSchema: chatSubscriptionSchema,
  },
  {
    name: "list_chat_subscriptions",
    description: "List this agent's active chat subscriptions.",
    inputSchema: objectSchema.parse({ type: "object", properties: {}, additionalProperties: false }),
  },
] as const;

/** Tools for agents without MCP Events, offered only to connections the operator bound to a receiver. */
function registerChatTools(
  server: Server,
  connectionId: string,
  database: BridgeDatabase,
  resolveChatIds?: ChatIdResolver,
) {
  server.setRequestHandler("tools/list", () => ({
    tools: chatTools.map((tool) => ({ ...tool })),
  }));
  server.setRequestHandler("tools/call", async ({ params }) => {
    let result: unknown;
    try {
      if (params.name === "subscribe_chats")
        result = await subscribeChats(connectionId, params.arguments ?? {}, database, { resolveChatIds });
      else if (params.name === "unsubscribe_chats")
        result = await unsubscribeChats(connectionId, params.arguments ?? {}, database, { resolveChatIds });
      else if (params.name === "list_chat_subscriptions") result = listChatSubscriptions(connectionId, database);
      else throw new ProtocolError(-32602, `Unknown tool: ${params.name}`);
    } catch (error) {
      if (error instanceof ProtocolError) throw error;
      const message =
        error instanceof UnknownChatError
          ? "Unknown chat in chatIds. Find chat IDs with Beeper MCP."
          : error instanceof z.ZodError
            ? "Invalid arguments: pass chatIds and optionally events."
            : "Could not update subscriptions.";
      return { content: [{ type: "text" as const, text: message }], isError: true };
    }
    return {
      content: [{ type: "text" as const, text: JSON.stringify(result) }],
      structuredContent: z.record(z.string(), z.unknown()).parse(result),
    };
  });
}

function serverFor(connectionId: string, { database, config, sender, resolveChatIds }: McpDependencies) {
  const receiver = config.connections.find((connection) => connection.id === connectionId)?.receiver;
  const server = new Server(
    { name: "beeper-agent-bridge", version: "0.0.0" },
    { capabilities: receiver ? { ...capabilities, tools: {} } : capabilities },
  );
  if (receiver) registerChatTools(server, connectionId, database, resolveChatIds);
  const destinations = config.callbackDestinations;
  server.setRequestHandler("events/list", { params: z.object({ cursor: z.null().optional() }).default({}) }, () =>
    listMcpEvents(),
  );
  server.setRequestHandler("events/subscribe", { params: subscriptionSchema }, async (params) => {
    try {
      return await subscribeMcpEvent(connectionId, params, database, { sender, destinations, resolveChatIds });
    } catch (error) {
      if (error instanceof UnknownChatError) throw new ProtocolError(-32602, "Unknown chat in chatIds.");
      if (error instanceof CallbackEndpointError)
        throw new ProtocolError(error.code, "Callback verification failed.", { reason: error.reason });
      if (error instanceof z.ZodError) throw new ProtocolError(-32602, "Invalid event subscription.");
      throw new ProtocolError(-32603, "Could not save event subscription.");
    }
  });
  server.setRequestHandler("events/unsubscribe", { params: identitySchema }, async (params) => {
    try {
      return await unsubscribeMcpEvent(connectionId, params, database, { destinations, resolveChatIds });
    } catch (error) {
      if (error instanceof UnknownChatError) throw new ProtocolError(-32602, "Unknown chat in chatIds.");
      if (error instanceof SubscriptionNotFoundError)
        throw new ProtocolError(error.code, error.message, { kind: "subscription" });
      if (error instanceof CallbackEndpointError)
        throw new ProtocolError(error.code, "Callback verification failed.", { reason: error.reason });
      throw error;
    }
  });
  return server;
}

export function createMcpRequestHandler(dependencies: McpDependencies) {
  return async (request: Request): Promise<Response> => {
    const connectionId = authenticate(request, dependencies.config);
    if (!connectionId) return new Response(null, { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
    const response = await createMcpHandler(() => serverFor(connectionId, dependencies)).fetch(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
}
