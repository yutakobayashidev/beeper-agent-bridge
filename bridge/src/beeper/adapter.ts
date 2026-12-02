import { readFileSync } from "node:fs";
import { z } from "zod";
import { beeperMessageText } from "./message-text";

const id = z.string().min(1).max(1024);
const messageSchema = z.object({
  id,
  chatID: id,
  accountID: id,
  timestamp: z.iso.datetime({ offset: true }),
  senderName: z.string().optional(),
  senderID: id.optional(),
  text: z.string().transform(beeperMessageText).optional(),
  type: z.string().optional(),
  isSender: z.boolean().optional(),
  isDeleted: z.boolean().optional(),
  isHidden: z.boolean().optional(),
  editedTimestamp: z.string().optional(),
});
const messagePageSchema = z.object({
  items: z.array(messageSchema),
  hasMore: z.boolean(),
  oldestCursor: z.string().nullable(),
  newestCursor: z.string().nullable(),
});
const socketMessageSchema = z.object({ type: z.string() }).loose();
export type BeeperMessage = z.infer<typeof messageSchema>;
export type BeeperMessagePage = z.infer<typeof messagePageSchema>;
export type BeeperWatchChat = { chatId: string; startedAt: string };

/** Read-only access to one Beeper host. The bridge never sends through this adapter. */
export interface BeeperAdapter {
  targetId: string;
  readMessages(this: void, chatId: string, cursor?: string, direction?: "before" | "after"): Promise<BeeperMessagePage>;
  watch(this: void, chatIds: string[], onChange: () => void, onClose: () => void): () => void;
}

/** A chat ID that the Beeper host does not know. Maps to InvalidParams for MCP clients. */
export class UnknownChatError extends Error {
  constructor() {
    super("Unknown Beeper chat.");
  }
}

export type BeeperAdapterOptions = {
  /** Desktop API base URL, such as `http://127.0.0.1:23373`. */
  apiUrl?: string;
  token?: string;
  /** Names this Beeper host in checkpoints and event data. */
  targetId?: string;
  fetch?: typeof fetch;
};

/** Talks to the Desktop API directly: HTTP for messages and the WebSocket for change signals. */
export function createBeeperAdapter(
  options: BeeperAdapterOptions = {},
): BeeperAdapter & { resolveChatId(this: void, chatId: string): Promise<string> } {
  const apiUrl = new URL(options.apiUrl ?? process.env.BEEPER_API_URL ?? "http://127.0.0.1:23373");
  const tokenFile = process.env.BEEPER_TOKEN_FILE;
  const token = (
    options.token ??
    process.env.BEEPER_TOKEN ??
    (tokenFile ? readFileSync(tokenFile, "utf8") : "")
  ).trim();
  if (!token) throw new Error("Set BEEPER_TOKEN or BEEPER_TOKEN_FILE to a Beeper Desktop API token.");
  const targetId = (options.targetId ?? process.env.BEEPER_HOST_ID ?? "beeper").trim();
  const request = options.fetch ?? fetch;
  const headers = { Authorization: `Bearer ${token}` };
  return {
    targetId,
    /** Accept a local chat ID, such as `330` from Beeper MCP, and return the canonical one. */
    async resolveChatId(chatId) {
      const url = new URL(`/v1/chats/${encodeURIComponent(id.parse(chatId))}`, apiUrl);
      let response: Response;
      try {
        response = await request(url, { headers, signal: AbortSignal.timeout(20_000) });
      } catch {
        throw new Error("Beeper read failed.");
      }
      if (response.status === 404) throw new UnknownChatError();
      if (!response.ok) throw new Error(`Beeper read failed with HTTP ${response.status}.`);
      try {
        return z.object({ id }).parse(await response.json()).id;
      } catch {
        throw new Error("Beeper returned an invalid response.");
      }
    },
    async readMessages(chatId, cursor, direction = "before") {
      const url = new URL(`/v1/chats/${encodeURIComponent(id.parse(chatId))}/messages`, apiUrl);
      if (cursor) {
        url.searchParams.set("cursor", cursor);
        url.searchParams.set("direction", direction);
      }
      let response: Response;
      try {
        response = await request(url, { headers, signal: AbortSignal.timeout(20_000) });
      } catch {
        // Error objects can carry the URL, which names the chat.
        throw new Error("Beeper read failed.");
      }
      if (!response.ok) throw new Error(`Beeper read failed with HTTP ${response.status}.`);
      try {
        return messagePageSchema.parse(await response.json());
      } catch {
        throw new Error("Beeper returned an invalid response.");
      }
    },
    watch(chatIds, onChange, onClose) {
      if (!chatIds.length) throw new Error("Beeper watch requires explicit chats.");
      const chatIDs = chatIds.map((chatId) => id.parse(chatId));
      const url = new URL("/v1/ws", apiUrl);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(url, { headers });
      let closed = false;
      const close = () => {
        if (!closed) {
          closed = true;
          onClose();
        }
      };
      socket.addEventListener("open", () => {
        socket.send(JSON.stringify({ type: "subscriptions.set", requestID: "watch", chatIDs }));
      });
      // The socket is a wake-up signal only: authoritative messages come from HTTP reconciliation.
      socket.addEventListener("message", (event) => {
        let message: z.infer<typeof socketMessageSchema>;
        try {
          message = socketMessageSchema.parse(JSON.parse(String(event.data)));
        } catch {
          return;
        }
        if (message.type === "message.upserted" || message.type === "message.deleted") onChange();
        else if (message.type === "error") socket.close();
      });
      socket.addEventListener("error", close);
      socket.addEventListener("close", close);
      return () => {
        closed = true;
        socket.close();
      };
    },
  };
}
