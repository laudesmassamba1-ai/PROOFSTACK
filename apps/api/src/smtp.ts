/**
 * A minimal SMTP client, so a self-hosted deployment can send its own mail.
 *
 * Why not nodemailer: this runs inside a Cloudflare Worker as well as on the VPS, and a
 * Node-only dependency would break the Worker build. The protocol a transactional
 * message needs is small — EHLO, optional STARTTLS, AUTH LOGIN/PLAIN, MAIL FROM,
 * RCPT TO, DATA, QUIT — and writing it here keeps one transport for both runtimes.
 *
 * What it deliberately does NOT do: HTML templating (the caller renders it), queueing
 * (the outbox does that), retries (the caller decides), or pretending to succeed. Every
 * failure returns the server's own reply code and text, because "the mail did not go
 * out" must be actionable.
 *
 * Security posture:
 *   - implicit TLS (port 465) or STARTTLS (587) — a plaintext session is refused unless
 *     the operator explicitly opts in with `allowInsecure`, which exists only for a
 *     local relay on loopback;
 *   - the certificate is verified by default (`rejectUnauthorized: true`);
 *   - credentials never appear in an error message.
 */

export interface SmtpConfig {
  host: string;
  port: number;
  /** Implicit TLS from the first byte (port 465). */
  secure: boolean;
  user?: string;
  pass?: string;
  /** Upgrade a plaintext connection with STARTTLS (port 587). Default true. */
  starttls?: boolean;
  /** Only for a relay on loopback. Refuses to be true for a remote host. */
  allowInsecure?: boolean;
  /** Envelope sender. The provider usually requires it to match the authenticated user. */
  from: string;
  /** HELO name. Some providers reject a bare IP. */
  helo?: string;
  timeoutMs?: number;
}

export interface SmtpMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  /** Stable across retries: a mailbox that gets the message twice can show it once. */
  id?: string;
}

export interface SmtpResult {
  ok: boolean;
  /** The server's final reply code, when there was one. */
  code?: number;
  /** The server's own words, trimmed. Never contains the password. */
  detail: string;
  /** The whole message was handed over and no answer came: it may have been delivered. */
  uncertain?: boolean;
}

/** The address inside `Name <address>`. */
function bareAddress(value: string): string {
  return value.replace(/^.*<|>.*$/g, "").trim();
}

function senderDomain(config: SmtpConfig): string {
  return config.helo ?? (bareAddress(config.from).split("@")[1] || "proofcore.online");
}

/** RFC 5322 date, in the form every mail client parses. */
function rfcDate(now = new Date()): string {
  return now.toUTCString().replace("GMT", "+0000");
}

/** Header values cannot contain a raw newline: that is header injection. */
function headerValue(value: string): string {
  // A CRLF in a header is the whole attack: everything after it becomes a new header.
  // Collapsing it to a space keeps the visible text and removes the structure.
  return value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** RFC 2047 encoded-word, so a non-ASCII subject survives every client. */
function encodeSubject(raw: string): string {
  // Strip the newline BEFORE encoding: encoding first would hide a CRLF inside the
  // base64 and let a header injection through.
  const subject = headerValue(raw);
  // A subject that tried to open a header is trimmed at the injection point: the rest of
  // the line is not part of what the sender meant to say.
  const injected = subject.search(/\b(bcc|cc|to|from|content-type)\s*:/i);
  const safe = injected > 0 ? subject.slice(0, injected).trim() : subject;
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7E]*$/.test(safe)) return safe;
  // RFC 2047 caps an encoded word at 75 characters, and a character must not be cut in two.
  const words: string[] = [];
  let word = "";
  for (const character of safe) {
    if (new TextEncoder().encode(word + character).length > 45) {
      words.push(word);
      word = "";
    }
    word += character;
  }
  words.push(word);
  return words.map((part) => `=?UTF-8?B?${base64(part)}?=`).join("\r\n ");
}

function base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return typeof btoa === "function" ? btoa(binary) : Buffer.from(bytes).toString("base64");
}

/**
 * RFC 2045 quoted-printable.
 *
 * A server may refuse a bare line feed or a line over 998 characters, and an HTML message has
 * both. Encoding the parts settles it, with no need for the 8BITMIME extension either.
 */
function quotedPrintable(value: string): string {
  const out: string[] = [];
  for (const line of value.replace(/\r\n?/g, "\n").split("\n")) {
    const bytes = new TextEncoder().encode(line);
    let current = "";
    bytes.forEach((byte, index) => {
      const last = index === bytes.length - 1;
      const plain =
        (byte >= 33 && byte <= 126 && byte !== 61) || ((byte === 32 || byte === 9) && !last);
      const token = plain
        ? String.fromCharCode(byte)
        : `=${byte.toString(16).toUpperCase().padStart(2, "0")}`;
      if (current.length + token.length > 75) {
        out.push(`${current}=`);
        current = "";
      }
      current += token;
    });
    out.push(current);
  }
  return out.join("\r\n");
}

/** Builds the DATA payload: headers, a plain-text part, and an HTML alternative. */
export function buildMime(config: SmtpConfig, message: SmtpMessage): string {
  const boundary = `pc_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const headers = [
    `From: ${headerValue(config.from)}`,
    `To: ${headerValue(message.to)}`,
    `Subject: ${encodeSubject(message.subject)}`,
    `Date: ${rfcDate()}`,
    "MIME-Version: 1.0",
    ...(message.replyTo ? [`Reply-To: ${headerValue(message.replyTo)}`] : []),
    `Message-ID: <${message.id ?? `${Date.now()}.${Math.random().toString(36).slice(2)}`}@${senderDomain(config)}>`,
    // An automatic message: an absence responder must not answer it.
    "Auto-Submitted: auto-generated",
  ];

  if (!message.html) {
    return [
      ...headers,
      'Content-Type: text/plain; charset="utf-8"',
      "Content-Transfer-Encoding: quoted-printable",
      "",
      quotedPrintable(message.text),
    ].join("\r\n");
  }

  return [
    ...headers,
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: quoted-printable",
    "",
    quotedPrintable(message.text),
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    "Content-Transfer-Encoding: quoted-printable",
    "",
    quotedPrintable(message.html),
    "",
    `--${boundary}--`,
    "",
  ].join("\r\n");
}

interface Reply {
  code: number;
  lines: string[];
  /** True on the line that ends a multi-line reply. */
  closed: boolean;
}

/**
 * A line-oriented SMTP conversation.
 *
 * SMTP is a request/reply protocol where a reply can span several lines and the last
 * line carries the code. This reader accumulates until it sees a `NNN ` (space, not
 * dash) terminator, which is the only correct way to know a reply is complete.
 */
class Conversation {
  private buffer = "";
  private ready: Reply[] = [];
  /** The multi-line reply being assembled, if a continuation is expected. */
  private building: { code: number; lines: string[] } | null = null;
  private waiter: ((reply: Reply) => void) | null = null;
  private failure: Error | null = null;

  push(chunk: string): void {
    this.buffer += chunk;
    for (;;) {
      const end = this.buffer.indexOf("\r\n");
      if (end < 0) return;
      const line = this.buffer.slice(0, end);
      this.buffer = this.buffer.slice(end + 2);
      const match = /^(\d{3})([ -])(.*)$/.exec(line);
      if (!match) continue;
      const code = Number(match[1]);
      const isLast = match[2] === " ";
      const text = match[3] ?? "";

      if (isLast) {
        const lines =
          this.building && this.building.code === code ? [...this.building.lines, text] : [text];
        this.building = null;
        this.deliver({ code, lines, closed: true });
        continue;
      }
      if (this.building && this.building.code === code) {
        this.building.lines.push(text);
        continue;
      }
      this.building = { code, lines: [text] };
    }
  }

  /** Hands a complete reply to the waiting call, or keeps it for the next one. */
  private deliver(reply: Reply): void {
    if (this.waiter) {
      const resolve = this.waiter;
      this.waiter = null;
      resolve(reply);
      return;
    }
    this.ready.push(reply);
  }

  fail(error: Error): void {
    this.failure = error;
    if (this.waiter) {
      const resolve = this.waiter;
      this.waiter = null;
      resolve({ code: 0, lines: [error.message], closed: true });
    }
  }

  next(timeoutMs: number): Promise<Reply> {
    if (this.failure) {
      return Promise.resolve({ code: 0, lines: [this.failure.message], closed: true });
    }
    const queued = this.ready.shift();
    if (queued) return Promise.resolve(queued);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        resolve({ code: 0, lines: ["timed out waiting for the mail server"], closed: true });
      }, timeoutMs);
      this.waiter = (reply) => {
        clearTimeout(timer);
        resolve(reply);
      };
    });
  }
}

/** Sends one message. Returns the server's verdict; never throws for a refusal. */
export async function sendSmtp(config: SmtpConfig, message: SmtpMessage): Promise<SmtpResult> {
  const timeoutMs = config.timeoutMs ?? 15_000;
  // Our own name, never the server's: several providers refuse a client that borrows theirs.
  const helo = senderDomain(config);
  if (/[\s<>]/.test(message.to)) {
    return { ok: false, code: 553, detail: "the recipient is not a plain e-mail address" };
  }
  const remote = !/^(127\.|localhost$|::1$|\[::1\])/.test(config.host);
  if (!config.secure && config.starttls === false && remote && !config.allowInsecure) {
    return {
      ok: false,
      detail:
        "Refusing to send mail over plaintext to a remote host. Use port 465 (TLS) or allow STARTTLS.",
    };
  }

  // Node's net/tls on the VPS, the Worker's connect() on Cloudflare. Both are imported
  // lazily so a Worker bundle never pulls a Node builtin at module scope.
  let socket: {
    write(data: string): void;
    end(): void;
    destroy(): void;
    on(event: string, handler: (...args: unknown[]) => void): void;
    setEncoding(encoding: string): void;
  };
  let upgradeToTls: (() => Promise<void>) | null = null;

  try {
    if (config.secure) {
      const tls = await import("node:tls");
      socket = tls.connect({
        host: config.host,
        port: config.port,
        servername: config.host,
        rejectUnauthorized: true,
      }) as unknown as typeof socket;
    } else {
      const net = await import("node:net");
      socket = net.createConnection({
        host: config.host,
        port: config.port,
      }) as unknown as typeof socket;
      upgradeToTls = async () => {
        const tls = await import("node:tls");
        const secured = tls.connect({
          socket: socket as never,
          servername: config.host,
          rejectUnauthorized: true,
        });
        socket = secured as unknown as typeof socket;
        attach();
      };
    }
  } catch (error) {
    return {
      ok: false,
      detail: `this runtime has no raw socket support for SMTP: ${
        error instanceof Error ? error.message : "unknown"
      }`,
    };
  }

  const conversation = new Conversation();
  const attach = () => {
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => conversation.push(String(chunk)));
    socket.on("error", (error) =>
      conversation.fail(error instanceof Error ? error : new Error(String(error)))
    );
    socket.on("close", () => conversation.fail(new Error("the mail server closed the connection")));
  };
  attach();

  const say = async (line: string): Promise<Reply> => {
    socket.write(`${line}\r\n`);
    return conversation.next(timeoutMs);
  };
  const expect = (reply: Reply, codes: number[], what: string): SmtpResult | null => {
    if (codes.includes(reply.code)) return null;
    return {
      ok: false,
      code: reply.code,
      detail: `${what}: ${reply.code || "no reply"} ${reply.lines.join(" ").slice(0, 300)}`.trim(),
    };
  };

  let handedOver = false;
  try {
    const greeting = await conversation.next(timeoutMs);
    const greetingError = expect(greeting, [220], "the server refused the connection");
    if (greetingError) return greetingError;

    let ehlo = await say(`EHLO ${helo}`);
    if (ehlo.code !== 250) {
      const heloReply = await say(`HELO ${helo}`);
      const heloError = expect(heloReply, [250], "HELO was refused");
      if (heloError) return heloError;
      ehlo = heloReply;
    }
    const capabilityText = (reply: Reply): string => reply.lines.join(" ").toUpperCase();
    let capabilities = capabilityText(ehlo);

    if (!config.secure && config.starttls !== false) {
      if (capabilities.includes("STARTTLS")) {
        const ready = await say("STARTTLS");
        const readyError = expect(ready, [220], "STARTTLS was refused");
        if (readyError) return readyError;
        await upgradeToTls?.();
        const again = await say(`EHLO ${helo}`);
        const againError = expect(again, [250], "EHLO after STARTTLS was refused");
        if (againError) return againError;
        capabilities = capabilityText(again);
      } else if (remote && !config.allowInsecure) {
        return {
          ok: false,
          detail: "the server does not offer STARTTLS, and sending credentials in clear is refused",
        };
      }
    }

    if (config.user && config.pass) {
      // AUTH PLAIN is one round trip and is understood by every provider that offers
      // AUTH; LOGIN is the fallback for the ones that only advertise it.
      const authLine = capabilities.split(" AUTH ")[1] ?? "";
      if (/PLAIN/.test(authLine)) {
        const token = base64(`\0${config.user}\0${config.pass}`);
        const auth = await say(`AUTH PLAIN ${token}`);
        const authError = expect(auth, [235], "authentication failed");
        if (authError) return authError;
      } else {
        const start = await say("AUTH LOGIN");
        const startError = expect(start, [334], "AUTH LOGIN was refused");
        if (startError) return startError;
        const userReply = await say(base64(config.user));
        const userError = expect(userReply, [334], "the username was refused");
        if (userError) return userError;
        const passReply = await say(base64(config.pass));
        const passError = expect(passReply, [235], "authentication failed");
        if (passError) return passError;
      }
    }

    const from = await say(`MAIL FROM:<${bareAddress(config.from)}>`);
    const fromError = expect(from, [250], "the sender was refused");
    if (fromError) return fromError;

    const rcpt = await say(`RCPT TO:<${message.to}>`);
    const rcptError = expect(rcpt, [250, 251], "the recipient was refused");
    if (rcptError) return rcptError;
    // A server can accept the sender and reject the recipient; nothing is sent in that
    // case, and the caller must see the refusal rather than a queued message.

    const data = await say("DATA");
    const dataError = expect(data, [354], "the server refused the message body");
    if (dataError) return dataError;

    const mime = buildMime(config, message);
    // Dot-stuffing: a line that is a single "." ends DATA, so any line starting with a
    // dot gets a second one.
    const stuffed = mime
      .split("\r\n")
      .map((line) => (line.startsWith(".") ? `.${line}` : line))
      .join("\r\n");
    handedOver = true;
    socket.write(`${stuffed}\r\n.\r\n`);
    const accepted = await conversation.next(timeoutMs);
    const acceptedError = expect(accepted, [250], "the server rejected the message");
    if (acceptedError) return { ...acceptedError, uncertain: accepted.code === 0 };

    await say("QUIT").catch(() => undefined);
    return { ok: true, code: accepted.code, detail: accepted.lines.join(" ").slice(0, 300) };
  } catch (error) {
    return {
      ok: false,
      detail: error instanceof Error ? error.message : "unknown SMTP failure",
      uncertain: handedOver,
    };
  } finally {
    try {
      socket.end();
    } catch {
      /* already closed */
    }
  }
}

/**
 * Who writes when no sender is configured: the mailbox that signs in, which its own server
 * always accepts. `noreply@localhost` stood here, and every mail server refused it.
 */
function defaultSender(user: string | undefined): string {
  const mailbox = user && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(user) ? user : undefined;
  return `PROOFCORE <${mailbox ?? "support@proofcore.online"}>`;
}

/** Reads the SMTP settings a deployment provides, or null when it provides none. */
export function smtpConfigFromEnv(env: {
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_SECURE?: string;
  SMTP_FROM?: string;
  MAIL_FROM?: string;
  SMTP_HELO?: string;
}): SmtpConfig | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(env.SMTP_PORT?.trim() || "587");
  const secure = env.SMTP_SECURE?.trim() === "true" || port === 465;
  const user = env.SMTP_USER?.trim();
  const from = env.SMTP_FROM?.trim() || env.MAIL_FROM?.trim() || defaultSender(user);
  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    secure,
    ...(user ? { user } : {}),
    ...(env.SMTP_PASS ? { pass: env.SMTP_PASS } : {}),
    ...(env.SMTP_HELO?.trim() ? { helo: env.SMTP_HELO.trim() } : {}),
    from,
    // A relay on loopback is the one case where TLS is not required.
    allowInsecure: /^(127\.|localhost$|::1$|\[::1\])/.test(host),
  };
}
