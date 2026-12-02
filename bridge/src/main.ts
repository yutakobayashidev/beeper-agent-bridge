import { createBeeperAdapter } from "./beeper/adapter";
import { startBeeperListener } from "./beeper/listener";
import { createBeeperListenerStore, listWatchChats } from "./beeper/store";
import { loadConfig } from "./config";
import { createHttpServer } from "./http";
import { createMcpRequestHandler } from "./mcp/server";
import { deliverToReceivers } from "./delivery/receivers";
import { deliverMcpEvents } from "./mcp-events/events";
import { createWebhookSender } from "./mcp-events/webhook";
import { openDatabase } from "./storage/database";

const config = loadConfig();
const databasePath = process.env.BRIDGE_DB_PATH;
if (!databasePath) throw new Error("BRIDGE_DB_PATH is required.");
const database = openDatabase(databasePath);
const sender = createWebhookSender(config.callbackDestinations);
// Receivers come from the operator configuration, so they may be on loopback next to the bridge.
const receiverSender = createWebhookSender(config.callbackDestinations, {
  operatorUrls: config.connections.flatMap((connection) => (connection.receiver ? [connection.receiver.url] : [])),
});

const adapter = createBeeperAdapter();
const resolveChatIds = (chatIds: string[]) => Promise.all(chatIds.map((chatId) => adapter.resolveChatId(chatId)));
const stopListener = startBeeperListener({
  adapter,
  store: createBeeperListenerStore(database),
  getChats: () => listWatchChats(database),
  onError: () => console.error("Beeper reconciliation failed; retrying."),
});

const controller = new AbortController();
let delivering: Promise<unknown> | undefined;
const deliveryTimer = setInterval(() => {
  delivering ??= Promise.all([
    deliverMcpEvents(database, { sender, signal: controller.signal }),
    deliverToReceivers(database, config, { sender: receiverSender, signal: controller.signal }),
  ])
    .catch(() => console.error("Event delivery failed; retrying."))
    .finally(() => (delivering = undefined));
}, 1000);

const [host = "127.0.0.1", port = "8787"] = (process.env.BRIDGE_LISTEN ?? "127.0.0.1:8787").split(/:(?=\d+$)/);
const server = createHttpServer(createMcpRequestHandler({ database, config, sender, resolveChatIds }));
server.listen(Number(port), host, () => console.log(`beeper-agent-bridge listening on ${host}:${port}`));

async function shutdown() {
  controller.abort();
  clearInterval(deliveryTimer);
  server.close();
  await stopListener();
  await delivering;
  database.$client.close();
}
process.once("SIGINT", () => void shutdown());
process.once("SIGTERM", () => void shutdown());
