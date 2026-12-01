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
      type: z.literal("grok-bot"),
      /** The URL a Grok Bot routine's webhook trigger issued. */
      url: z
        .string()
        .url()
        .refine((value) => new URL(value).protocol === "https:", "Use an https URL."),
      /** File holding the routine's bearer key, read at delivery time. */
      keyFile: z.string().min(1),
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
