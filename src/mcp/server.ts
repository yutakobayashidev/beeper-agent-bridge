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

function serverFor(connectionId: string, { database, config, sender, resolveChatIds }: McpDependencies) {
  const server = new Server({ name: "beeper-agent-bridge", version: "0.0.0" }, { capabilities });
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
