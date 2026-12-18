/**
 * The fake upstreams as an HTTP server, for the browser tests: the app's
 * server is started with `SUN_UPSTREAM_ORIGIN=http://localhost:<port>`, and
 * asks `<origin>/<host>/<path>` for `https://<host>/<path>`.
 *
 *   pnpm exec tsx tests/upstream/server.ts [port]
 */
import http from "node:http";

import { fakeUpstreamResponse } from "./fakeUpstream";

const port = Number(process.argv[2] ?? process.env.UPSTREAM_PORT ?? 3999);

http
  .createServer(async (request, response) => {
    if (request.url === "/health") {
      response.writeHead(200).end("ok");
      return;
    }
    const [, host, ...rest] = (request.url ?? "/").split("/");
    const answer = fakeUpstreamResponse(`https://${host}/${rest.join("/")}`);
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(Buffer.from(await answer.arrayBuffer()));
  })
  .listen(port, () => console.log(`fake upstreams on http://localhost:${port}`));
