import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { z } from "zod";

const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/, "Use a lowercase SHA-256 hex digest.");
const origin = z
  .string()
  .url()
  .refine((value) => new URL(value).origin === value, "Use an origin without a path, such as https://host:443.");

/**
 * Where events go for an agent without MCP Events. Only the operator sets it; an agent's tool
 * calls choose chats and event types, never the destination or its credentials (ADR 0003).
 */
const receiverSchema = z.discriminatedUnion("type", [
  z
    .object({
      /** A generic HTTPS endpoint, such as muse-link or a Grok Bot routine trigger. */
      type: z.literal("webhook"),
      url: z.string().url(),
      /** File holding the bearer token, read at delivery time. */
      tokenFile: z.string().min(1),
      /**
       * Whether the receiver deduplicates on `Idempotency-Key`. Only then are uncertain
       * outcomes retried; otherwise they are recorded as unknown and never resent (ADR 0002).
       */
      idempotent: z.boolean(),
    })
    .strict(),
]);
export type Receiver = z.infer<typeof receiverSchema>;

/** Operator configuration. Agents and event bodies cannot change any of it (ADR 0003). */
export const bridgeConfigSchema = z
  .object({
    /** Each agent connection authenticates with its own bearer token; only the SHA-256 digest is stored here. */
    connections: z
      .array(
        z
          .object({ id: z.string().min(1).max(128), tokenSha256: sha256Hex, receiver: receiverSchema.optional() })
          .strict(),
      )
      .min(1),
    /** Private callback origins the operator allows, pinned to the addresses DNS must return. */
    callbackDestinations: z
      .record(origin, z.array(z.string().refine((value) => isIP(value) !== 0, "Use an IP address.")).min(1))
      .default({}),
  })
  .strict()
  .superRefine((config, context) => {
    const ids = config.connections.map((connection) => connection.id);
    if (new Set(ids).size !== ids.length)
      context.addIssue({ code: "custom", message: "Connection IDs must be unique.", path: ["connections"] });
  });
export type BridgeConfig = z.infer<typeof bridgeConfigSchema>;
export type CallbackDestinations = BridgeConfig["callbackDestinations"];

export function loadConfig(path = process.env.BRIDGE_CONFIG_FILE) {
  if (!path) throw new Error("BRIDGE_CONFIG_FILE is required.");
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error("Could not read BRIDGE_CONFIG_FILE as JSON.");
  }
  return bridgeConfigSchema.parse(raw);
}
