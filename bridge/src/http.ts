import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";

const maxBodyBytes = 1_048_576;

async function toRequest(incoming: IncomingMessage, origin: string) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers))
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) headers.append(name, item);
  const method = incoming.method ?? "GET";
  let body: Buffer | undefined;
  if (method !== "GET" && method !== "HEAD") {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of incoming) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
      size += buffer.length;
      if (size > maxBodyBytes) throw new RangeError("Request body too large.");
      chunks.push(buffer);
    }
    body = Buffer.concat(chunks);
  }
  return new Request(new URL(incoming.url ?? "/", origin), { method, headers, body });
}

async function send(response: Response, outgoing: ServerResponse) {
  outgoing.statusCode = response.status;
  response.headers.forEach((value, name) => outgoing.setHeader(name, value));
  const body = response.body;
  if (!body) {
    outgoing.end();
    return;
  }
  await new Promise<void>((resolve, reject) => {
    Readable.fromWeb(body).on("error", reject).pipe(outgoing).on("finish", resolve).on("error", reject);
  });
}

/** Serve `/mcp` with a fetch-style handler. Everything else is 404. */
export function createHttpServer(handleMcp: (request: Request) => Promise<Response>) {
  return createServer((incoming, outgoing) => {
    void (async () => {
      try {
        const path = new URL(incoming.url ?? "/", "http://localhost").pathname;
        const response =
          path === "/mcp"
            ? await handleMcp(await toRequest(incoming, "http://localhost"))
            : new Response(null, { status: 404 });
        await send(response, outgoing);
      } catch (error) {
        if (!outgoing.headersSent) {
          outgoing.statusCode = error instanceof RangeError ? 413 : 500;
          outgoing.end();
        } else outgoing.destroy();
      }
    })();
  });
}
