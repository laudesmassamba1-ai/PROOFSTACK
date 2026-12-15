import { lookup as systemLookup } from "node:dns";
import { createServer, request as httpRequest, type IncomingMessage, type Server } from "node:http";
import { BlockList, connect, isIP, type LookupFunction, type Socket } from "node:net";
import { Agent, buildConnector, fetch as undiciFetch } from "undici";

/**
 * The public internet, and nothing else.
 *
 * The scan engine opens addresses that strangers type. A name can point at this machine or
 * its private network, or start to between two requests, so the check is on the address
 * actually dialled, never on the name alone. Node requests go through `publicFetch`; the
 * browser goes through `startPublicProxy`, which covers every file a page loads.
 */
const PRIVATE = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  PRIVATE.addSubnet(network, prefix, "ipv4");
}
/** The only IPv6 space given out to the public internet, minus what wraps an IPv4 address. */
const PUBLIC_V6 = new BlockList();
PUBLIC_V6.addSubnet("2000::", 3, "ipv6");
const WRAPPED_V6 = new BlockList();
WRAPPED_V6.addSubnet("2001::", 23, "ipv6");
WRAPPED_V6.addSubnet("2001:db8::", 32, "ipv6");
WRAPPED_V6.addSubnet("2002::", 16, "ipv6");

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !PRIVATE.check(address, "ipv4");
  if (family === 6) return PUBLIC_V6.check(address, "ipv6") && !WRAPPED_V6.check(address, "ipv6");
  return false;
}

export class PrivateAddressError extends Error {
  readonly code = "EPRIVATE";
  constructor(host: string) {
    super(`${host} does not lead to the public internet.`);
  }
}

type Resolve = typeof systemLookup;

/** A DNS lookup that only ever answers with public addresses. */
export function publicLookup(resolve: Resolve = systemLookup): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname, { ...options, all: true }, (error, found) => {
      if (error) return callback(error, "", 0);
      // One private answer among public ones is a trap, not a choice.
      const first = found[0];
      if (!first || !found.every((entry) => isPublicAddress(entry.address))) {
        return callback(new PrivateAddressError(hostname), "", 0);
      }
      if (options.all) return callback(null, found);
      callback(null, first.address, first.family);
    });
  };
}

const bare = (host: string) => host.replace(/^\[|\]$/g, "");

/** Connections to the public internet only, whether the host is a name or a number. */
export function publicAgent(resolve?: Resolve): Agent {
  const connector = buildConnector({ lookup: publicLookup(resolve) });
  return new Agent({
    headersTimeout: 0,
    bodyTimeout: 0,
    connect(options, callback) {
      const host = bare(options.hostname);
      // An address written as numbers is never looked up, so it is checked here.
      if (isIP(host) && !isPublicAddress(host)) callback(new PrivateAddressError(host), null);
      else connector(options, callback);
    },
  });
}

/** `fetch`, for addresses of the public internet only. */
export function createPublicFetch(resolve?: Resolve): typeof fetch {
  const dispatcher = publicAgent(resolve);
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    // The agent and the fetch of the same library: Node's own fetch may be another version.
    const response = await undiciFetch(url, { ...init, dispatcher } as never);
    return response as unknown as Response;
  };
}

/** The proxy the engine's browser is started with. It listens on this machine only. */
export async function startPublicProxy(
  resolve?: Resolve
): Promise<{ url: string; close: () => Promise<void> }> {
  const lookup = publicLookup(resolve);
  const allowed = (host: string) => !isIP(host) || isPublicAddress(host);

  const server: Server = createServer((incoming: IncomingMessage, outgoing) => {
    const refuse = (status: number) => {
      if (!outgoing.headersSent) outgoing.writeHead(status);
      outgoing.end();
    };
    let url: URL;
    try {
      url = new URL(incoming.url ?? "");
    } catch {
      return refuse(400);
    }
    const host = bare(url.hostname);
    if (url.protocol !== "http:" || !allowed(host)) return refuse(403);
    const { "proxy-connection": _proxy, ...headers } = incoming.headers;
    const upstream = httpRequest(
      {
        host,
        port: url.port || 80,
        path: `${url.pathname}${url.search}`,
        method: incoming.method,
        headers,
        lookup,
      },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
        response.on("error", () => outgoing.destroy());
      }
    );
    upstream.on("error", (error) => refuse(error instanceof PrivateAddressError ? 403 : 502));
    outgoing.on("close", () => upstream.destroy());
    incoming.pipe(upstream);
  });

  server.on("connect", (incoming: IncomingMessage, client: Socket, head: Buffer) => {
    client.on("error", () => client.destroy());
    const refuse = (status: string) => client.end(`HTTP/1.1 ${status}\r\n\r\n`);
    let url: URL;
    try {
      url = new URL(`http://${incoming.url ?? ""}`);
    } catch {
      return refuse("400 Bad Request");
    }
    const host = bare(url.hostname);
    if (!allowed(host)) return refuse("403 Forbidden");
    const upstream = connect({ host, port: Number(url.port || 80), lookup }, () => {
      client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head.length > 0) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    upstream.on("error", (error) => {
      if (upstream.bytesRead > 0) client.destroy();
      else refuse(error instanceof PrivateAddressError ? "403 Forbidden" : "502 Bad Gateway");
    });
    client.on("close", () => upstream.destroy());
    upstream.on("close", () => client.end());
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("The proxy has no port.");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
