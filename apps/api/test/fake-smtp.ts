import { createServer, type Server, type Socket } from "node:net";

/**
 * A mail server on loopback that keeps what it accepts. `script` decides the answer to each
 * message, in order: "ok", a refusal ("451 try later"), or "hang up" after the body, which is
 * the one case where nobody can tell whether the message was delivered.
 */
export interface FakeMailbox {
  port: number;
  messages: { to: string; raw: string; text: string; html: string; subject: string }[];
  script: string[];
  connections: number;
  close: () => Promise<void>;
}

function decodeQuotedPrintable(value: string): string {
  const bytes: number[] = [];
  const joined = value.replace(/=\r\n/g, "");
  for (let index = 0; index < joined.length; index += 1) {
    if (joined[index] === "=") {
      bytes.push(Number.parseInt(joined.slice(index + 1, index + 3), 16));
      index += 2;
    } else bytes.push(joined.charCodeAt(index));
  }
  return Buffer.from(bytes).toString("utf8");
}

function part(raw: string, type: string): string {
  const start = raw.indexOf(`Content-Type: ${type}`);
  if (start < 0) return "";
  const body = raw.indexOf("\r\n\r\n", start) + 4;
  const end = raw.indexOf("\r\n--", body);
  return decodeQuotedPrintable(raw.slice(body, end < 0 ? undefined : end));
}

export async function fakeMailbox(script: string[] = []): Promise<FakeMailbox> {
  const sockets = new Set<Socket>();
  const box: FakeMailbox = {
    port: 0,
    messages: [],
    script,
    connections: 0,
    close: async () => undefined,
  };
  const server: Server = createServer((socket) => {
    box.connections += 1;
    sockets.add(socket);
    socket.on("error", () => undefined);
    let buffer = "";
    let to = "";
    let body: string[] | null = null;
    const say = (line: string) => socket.write(`${line}\r\n`);
    say("220 fake ready");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("latin1");
      for (let end = buffer.indexOf("\r\n"); end >= 0; end = buffer.indexOf("\r\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (body) {
          if (line !== ".") {
            body.push(line.startsWith("..") ? line.slice(1) : line);
            continue;
          }
          const raw = body.join("\r\n");
          body = null;
          const answer = box.script.shift() ?? "ok";
          if (answer === "hang up") {
            socket.destroy();
            return;
          }
          if (answer !== "ok") {
            say(answer);
            continue;
          }
          const subject = (/^Subject: ((?:.|\r\n )*)/m.exec(raw)?.[1] ?? "").replace(
            /=\?UTF-8\?B\?([^?]*)\?=(?:\r\n )?/g,
            (_match, word: string) => Buffer.from(word, "base64").toString("utf8")
          );
          box.messages.push({
            to,
            raw,
            subject,
            text: part(raw, "text/plain"),
            html: part(raw, "text/html"),
          });
          say("250 queued");
        } else if (/^(EHLO|HELO)/.test(line)) say("250 fake");
        else if (line.startsWith("RCPT")) {
          to = /<(.*)>/.exec(line)?.[1] ?? "";
          say("250 ok");
        } else if (line === "DATA") {
          body = [];
          say("354 go");
        } else if (line === "QUIT") {
          say("221 bye");
          socket.end();
        } else say("250 ok");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  box.port = typeof address === "object" && address ? address.port : 0;
  box.close = () =>
    new Promise((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(() => resolve());
    });
  return box;
}

export function smtpEnv(box: FakeMailbox): Record<string, string> {
  return {
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(box.port),
    SMTP_FROM: "PROOFCORE <support@proofcore.online>",
    MAIL_FROM: "PROOFCORE <support@proofcore.online>",
    MAIL_MAX_PER_MINUTE: "600",
  };
}
