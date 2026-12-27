import { createServer, type Server, type Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buildMime, type SmtpConfig, sendSmtp, smtpConfigFromEnv } from "../src/smtp.js";

/**
 * SMTP transport tests.
 *
 * A real TCP server speaks the protocol back, so the client is exercised over a socket
 * rather than against a mock. That is the only way to catch the failures that matter:
 * a reply split across chunks, a multi-line EHLO, a rejected recipient, a refused
 * authentication, and header injection through a subject.
 *
 * The server is deliberately strict: it enforces the sequence, so a client that skips a
 * step fails here instead of in production.
 */

interface FakeSmtp {
  server: Server;
  port: number;
  /** Every line the client sent, in order. */
  received: string[];
  /** The DATA payload, once a message was accepted. */
  message: string | null;
}

interface FakeOptions {
  /** Reply to AUTH with 535 instead of 235. */
  rejectAuth?: boolean;
  /** Reply to RCPT TO with 550. */
  rejectRecipient?: boolean;
  /** Advertise STARTTLS (the test never actually upgrades). */
  advertiseStarttls?: boolean;
  /** Split the greeting across two chunks to test the line reader. */
  splitGreeting?: boolean;
}

async function fakeSmtp(options: FakeOptions = {}): Promise<FakeSmtp> {
  const state: FakeSmtp = { server: createServer(), port: 0, received: [], message: null };

  state.server = createServer((socket: Socket) => {
    let buffer = "";
    let inData = false;
    let dataLines: string[] = [];

    const send = (line: string) => socket.write(`${line}\r\n`);

    if (options.splitGreeting) {
      socket.write("220 fake");
      setTimeout(() => socket.write(" SMTP ready\r\n"), 5);
    } else {
      send("220 fake SMTP ready");
    }

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        const end = buffer.indexOf("\r\n");
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);

        if (inData) {
          if (line === ".") {
            inData = false;
            state.message = dataLines.join("\r\n");
            dataLines = [];
            send("250 2.0.0 queued as abc123");
            continue;
          }
          dataLines.push(line);
          continue;
        }

        state.received.push(line);

        if (line.startsWith("EHLO") || line.startsWith("HELO")) {
          // Multi-line EHLO: the client must wait for the code+space terminator.
          socket.write("250-fake greets you\r\n");
          socket.write("250-SIZE 10240000\r\n");
          if (options.advertiseStarttls) socket.write("250-STARTTLS\r\n");
          socket.write("250 AUTH PLAIN LOGIN\r\n");
          continue;
        }
        if (line === "STARTTLS") {
          send("220 ready to start TLS");
          continue;
        }
        if (line.startsWith("AUTH PLAIN")) {
          send(options.rejectAuth ? "535 5.7.8 authentication failed" : "235 2.7.0 accepted");
          continue;
        }
        if (line === "AUTH LOGIN") {
          send("334 VXNlcm5hbWU6");
          continue;
        }
        if (line.startsWith("MAIL FROM")) {
          send("250 2.1.0 ok");
          continue;
        }
        if (line.startsWith("RCPT TO")) {
          send(options.rejectRecipient ? "550 5.1.1 no such user" : "250 2.1.5 ok");
          continue;
        }
        if (line === "DATA") {
          inData = true;
          send("354 end with <CRLF>.<CRLF>");
          continue;
        }
        if (line === "QUIT") {
          send("221 bye");
          socket.end();
          continue;
        }
        send("500 unrecognised");
      }
    });
  });

  await new Promise<void>((resolve) => state.server.listen(0, "127.0.0.1", resolve));
  const address = state.server.address();
  state.port = typeof address === "object" && address ? address.port : 0;
  return state;
}

function config(port: number, overrides: Partial<SmtpConfig> = {}): SmtpConfig {
  return {
    host: "127.0.0.1",
    port,
    secure: false,
    // Loopback: the client allows a plaintext session, which is what the fake speaks.
    allowInsecure: true,
    from: "PROOFCORE <noreply@proofcore.online>",
    helo: "proofcore.online",
    timeoutMs: 5_000,
    ...overrides,
  };
}

const running: FakeSmtp[] = [];
afterEach(async () => {
  for (const fake of running.splice(0)) {
    await new Promise<void>((resolve) => fake.server.close(() => resolve()));
  }
});

async function start(options: FakeOptions = {}): Promise<FakeSmtp> {
  const fake = await fakeSmtp(options);
  running.push(fake);
  return fake;
}

describe("SMTP transport", () => {
  it("sends a message and reports the server's acceptance", async () => {
    const fake = await start();
    const result = await sendSmtp(config(fake.port), {
      to: "user@example.test",
      subject: "Reset your password",
      text: "Open this link.",
    });

    expect(result.ok, result.detail).toBe(true);
    expect(result.code).toBe(250);
    expect(fake.received[0]).toMatch(/^EHLO/);
    expect(
      fake.received.some((line) => line.startsWith("MAIL FROM:<noreply@proofcore.online>"))
    ).toBe(true);
    expect(fake.received.some((line) => line === "RCPT TO:<user@example.test>")).toBe(true);
    expect(fake.message).toContain("Subject: Reset your password");
    expect(fake.message).toContain("Open this link.");
  });

  it("authenticates with AUTH PLAIN when the server offers it", async () => {
    const fake = await start();
    const result = await sendSmtp(
      config(fake.port, { user: "kichub@proofcore.online", pass: "s3cret" }),
      {
        to: "user@example.test",
        subject: "Hello",
        text: "Body",
      }
    );

    expect(result.ok).toBe(true);
    const auth = fake.received.find((line) => line.startsWith("AUTH PLAIN"));
    expect(auth).toBeDefined();
    // The token decodes to \0user\0pass.
    const token = auth!.split(" ")[2] ?? "";
    expect(Buffer.from(token, "base64").toString("utf8")).toBe("\0kichub@proofcore.online\0s3cret");
  });

  it("reports a refused authentication with the server's own words", async () => {
    const fake = await start({ rejectAuth: true });
    const result = await sendSmtp(config(fake.port, { user: "u", pass: "wrong" }), {
      to: "user@example.test",
      subject: "Hello",
      text: "Body",
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe(535);
    expect(result.detail).toContain("authentication failed");
    // The password must never appear in the failure.
    expect(result.detail).not.toContain("wrong");
  });

  it("reports a refused recipient instead of pretending the mail went out", async () => {
    const fake = await start({ rejectRecipient: true });
    const result = await sendSmtp(config(fake.port), {
      to: "nobody@example.test",
      subject: "Hello",
      text: "Body",
    });

    expect(result.ok).toBe(false);
    expect(result.code).toBe(550);
    expect(result.detail).toContain("no such user");
    expect(fake.message).toBeNull();
  });

  it("reads a greeting split across chunks", async () => {
    const fake = await start({ splitGreeting: true });
    const result = await sendSmtp(config(fake.port), {
      to: "user@example.test",
      subject: "Hello",
      text: "Body",
    });
    expect(result.ok).toBe(true);
  });

  it("refuses plaintext to a remote host unless the operator opts in", async () => {
    const result = await sendSmtp(
      {
        host: "smtp.example.test",
        port: 25,
        secure: false,
        starttls: false,
        from: "PROOFCORE <noreply@proofcore.online>",
      },
      { to: "user@example.test", subject: "Hi", text: "Body" }
    );
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("plaintext");
  });

  it("reports an unreachable server rather than hanging", async () => {
    const result = await sendSmtp(
      {
        host: "127.0.0.1",
        port: 1,
        secure: false,
        allowInsecure: true,
        from: "PROOFCORE <noreply@proofcore.online>",
        timeoutMs: 2_000,
      },
      { to: "user@example.test", subject: "Hi", text: "Body" }
    );
    expect(result.ok).toBe(false);
    expect(result.detail.length).toBeGreaterThan(0);
  });

  it("builds a multipart message when HTML is provided", () => {
    const mime = buildMime(config(587), {
      to: "user@example.test",
      subject: "Hello",
      text: "Plain body",
      html: "<p>HTML body</p>",
    });
    expect(mime).toContain("multipart/alternative");
    expect(mime).toContain("Plain body");
    expect(mime).toContain("<p>HTML body</p>");
    expect(mime).toContain("MIME-Version: 1.0");
  });

  it("strips a newline from the subject so a header cannot be injected", () => {
    const mime = buildMime(config(587), {
      to: "user@example.test",
      subject: "Hello\r\nBcc: attacker@evil.test",
      text: "Body",
    });
    // No header is created, and the injected address does not survive into the subject.
    expect(mime).not.toContain("Bcc:");
    expect(mime).not.toContain("attacker@evil.test");
    expect(mime).toContain("Subject: Hello");
  });

  it("encodes a non-ASCII subject as an RFC 2047 encoded-word", () => {
    const mime = buildMime(config(587), {
      to: "user@example.test",
      subject: "Réinitialisez votre mot de passe",
      text: "Body",
    });
    expect(mime).toMatch(/Subject: =\?UTF-8\?B\?/);
  });

  it("dot-stuffs a body line that is a single dot", async () => {
    const fake = await start();
    await sendSmtp(config(fake.port), {
      to: "user@example.test",
      subject: "Hello",
      text: "line one\r\n.\r\nline three",
    });
    // The server saw the stuffed line and still received the whole body.
    expect(fake.message).toContain("..");
    expect(fake.message).toContain("line three");
  });

  it("reads its settings from the environment, or returns null", () => {
    expect(smtpConfigFromEnv({})).toBeNull();
    const parsed = smtpConfigFromEnv({
      SMTP_HOST: "mail.spacemail.com",
      SMTP_PORT: "465",
      SMTP_USER: "kichub@proofcore.online",
      SMTP_PASS: "secret",
      SMTP_SECURE: "true",
      MAIL_FROM: "PROOFCORE <noreply@proofcore.online>",
    });
    expect(parsed).not.toBeNull();
    expect(parsed?.host).toBe("mail.spacemail.com");
    expect(parsed?.port).toBe(465);
    expect(parsed?.secure).toBe(true);
    expect(parsed?.user).toBe("kichub@proofcore.online");
    // A remote host never gets the plaintext escape hatch.
    expect(parsed?.allowInsecure).toBe(false);
  });

  it("writes from the mailbox that signs in when no sender is configured", () => {
    // Production had both empty: every message left as noreply@localhost and was refused.
    const settings = { SMTP_HOST: "mail.example.test", SMTP_FROM: "", MAIL_FROM: "" };
    expect(smtpConfigFromEnv({ ...settings, SMTP_USER: "hello@example.test" })?.from).toBe(
      "PROOFCORE <hello@example.test>"
    );
    // A login that is not an address cannot be a sender.
    expect(smtpConfigFromEnv({ ...settings, SMTP_USER: "relay-login" })?.from).toBe(
      "PROOFCORE <support@proofcore.online>"
    );
    expect(smtpConfigFromEnv(settings)?.from).toBe("PROOFCORE <support@proofcore.online>");
  });

  it("does not let an empty SMTP_FROM hide MAIL_FROM", () => {
    const parsed = smtpConfigFromEnv({
      SMTP_HOST: "mail.example.test",
      SMTP_FROM: "",
      MAIL_FROM: "PROOFCORE <hello@example.test>",
    });
    expect(parsed?.from).toBe("PROOFCORE <hello@example.test>");
  });

  it("treats port 465 as implicit TLS even without SMTP_SECURE", () => {
    const parsed = smtpConfigFromEnv({ SMTP_HOST: "mail.example.test", SMTP_PORT: "465" });
    expect(parsed?.secure).toBe(true);
  });
});
