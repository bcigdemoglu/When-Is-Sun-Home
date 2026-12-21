/**
 * The fake upstreams as an HTTP server, for the browser tests: the app's
 * server is started with `SUN_UPSTREAM_ORIGIN=http://localhost:<port>`, and
 * asks `<origin>/<host>/<path>` for `https://<host>/<path>`.
 *
 *   pnpm exec tsx tests/upstream/server.ts [port]
 */
import http, { type IncomingMessage, type ServerResponse } from "node:http";

import { fakeUpstreamResponse } from "./fakeUpstream";

const port = Number(process.argv[2] ?? process.env["UPSTREAM_PORT"] ?? 3999);

async function respond(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (request.url === "/health") {
    response.writeHead(200).end("ok");
    return;
  }
  const [, host = "", ...rest] = (request.url ?? "/").split("/");
  const answer = fakeUpstreamResponse(`https://${host}/${rest.join("/")}`);
  response.writeHead(answer.status, Object.fromEntries(answer.headers));
  response.end(Buffer.from(await answer.arrayBuffer()));
}

http
  .createServer((request, response) => {
    respond(request, response).catch((error: unknown) => {
      // A fixture that cannot be read: say so in the log, and end the request.
      console.error(error);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    });
  })
  .listen(port, () => {
    console.log(`fake upstreams on http://localhost:${port}`);
  });
