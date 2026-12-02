import { readFileSync } from "node:fs";
import { and, eq, isNull, lte } from "drizzle-orm";
import { defaultMusePrompt, type BridgeConfig, type Receiver } from "../config";
import { CallbackEndpointError, type WebhookSender } from "../mcp-events/webhook";
import type { BridgeDatabase } from "../storage/database";
import { deliveries, mcpEventCallbacks, subscriptions } from "../storage/schema";

const maxAttempts = 8;
// These reasons are raised before any request is sent, so nothing reached the receiver.
const notSent = new Set(["invalid_url", "invalid_address", "payload_too_large"]);

type Outcome = { status: "acknowledged" | "failed" | "unknown" | "queued"; error: string | null };

/**
 * Decide what a send means for the delivery (ADR 0002). Only a receiver that deduplicates on
 * `Idempotency-Key` gets automatic retries after an uncertain outcome.
 */
export function receiverOutcome(receiver: Receiver, result: { status: number } | Error, attempts: number): Outcome {
  const idempotent = receiver.type === "muse-link" || receiver.idempotent;
  if (!(result instanceof Error)) {
    if (result.status >= 200 && result.status < 300) return { status: "acknowledged", error: null };
    const error = `http_${result.status}`;
    // 408 and 429 mean the receiver did not process the request.
    const retryable = result.status === 408 || result.status === 429 || (idempotent && result.status >= 500);
    if (result.status >= 400 && result.status < 500 && !retryable) return { status: "failed", error };
    if (!retryable) return { status: "unknown", error };
    return { status: attempts >= maxAttempts ? "failed" : "queued", error };
  }
  if (result instanceof CallbackEndpointError && notSent.has(result.reason))
    return { status: "failed", error: result.reason };
  if (!idempotent) return { status: "unknown", error: "transport_error" };
  return { status: attempts >= maxAttempts ? "failed" : "queued", error: "transport_error" };
}

/** What the receiver is sent: the event JSON, or for muse-link the prompt and the event as text. */
export function receiverBody(receiver: Receiver, event: string) {
  if (receiver.type !== "muse-link") return event;
  return JSON.stringify({ text: `${receiver.prompt ?? defaultMusePrompt}\n${event}` });
}

type DeliverOptions = {
  now?: number;
  sender: WebhookSender;
  signal?: AbortSignal;
  readToken?: (path: string) => string;
};

/** Send due deliveries for connections bound to a receiver. MCP Events deliveries are handled elsewhere. */
export async function deliverToReceivers(database: BridgeDatabase, config: BridgeConfig, options: DeliverOptions) {
  const now = options.now ?? Date.now();
  const readToken = options.readToken ?? ((path: string) => readFileSync(path, "utf8").trim());
  const receivers = new Map(config.connections.flatMap((c) => (c.receiver ? [[c.id, c.receiver] as const] : [])));
  let attempted = 0;
  let delivered = 0;
  const due = database
    .select({ delivery: deliveries, subscription: subscriptions })
    .from(deliveries)
    .innerJoin(subscriptions, eq(subscriptions.id, deliveries.subscriptionId))
    .leftJoin(mcpEventCallbacks, eq(mcpEventCallbacks.subscriptionId, deliveries.subscriptionId))
    .where(
      and(
        eq(deliveries.status, "queued"),
        lte(deliveries.nextAttemptAt, now),
        isNull(mcpEventCallbacks.subscriptionId),
      ),
    )
    .limit(50)
    .all();
  for (const { delivery, subscription } of due) {
    if (options.signal?.aborted) break;
    const receiver = receivers.get(subscription.connectionId);
    const settle = (status: Outcome["status"], error: string | null, attempts = delivery.attempts) =>
      database
        .update(deliveries)
        .set({
          status,
          attempts,
          lastError: error,
          settledAt: status === "queued" ? null : now,
          nextAttemptAt: now + Math.min(3_600_000, 1000 * 2 ** attempts),
        })
        .where(eq(deliveries.id, delivery.id))
        .run();
    if (!receiver) {
      settle("failed", "no_receiver");
      continue;
    }
    if (
      subscription.cancelledAt ||
      (subscription.expiresAt ?? Infinity) <= now ||
      delivery.createdAt < subscription.createdAt
    ) {
      settle("failed", "subscription_expired");
      continue;
    }
    let token: string;
    try {
      token = readToken(receiver.tokenFile);
    } catch {
      settle("failed", "token_unavailable");
      continue;
    }
    attempted++;
    let result: { status: number } | Error;
    try {
      result = await options.sender(receiver.url, receiverBody(receiver, delivery.body), {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "Idempotency-Key": delivery.eventId,
      });
    } catch (error) {
      // Never persist the URL, token, or remote response body.
      result = error instanceof Error ? error : new Error("send failed");
    }
    const attempts = delivery.attempts + 1;
    const outcome = receiverOutcome(receiver, result, attempts);
    settle(outcome.status, outcome.error, attempts);
    if (outcome.status === "acknowledged") delivered++;
  }
  return { attempted, delivered };
}
