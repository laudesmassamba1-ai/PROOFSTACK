import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { CdpConnection } from "../src/cdp.js";

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

describe("the socket to a browser on this machine", () => {
  it("is opened without compression: nothing crosses a network", async () => {
    const offered: (string | undefined)[] = [];
    const server = createServer().on("upgrade", (request, socket) => {
      offered.push(request.headers["sec-websocket-extensions"]);
      const accept = createHash("sha1")
        .update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest("base64");
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`
      );
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const connection = await CdpConnection.connect(`ws://127.0.0.1:${port}/`);
    expect(connection.closed).toBe(false);
    expect(offered).toEqual([undefined]);
    connection.close();
  });
});
