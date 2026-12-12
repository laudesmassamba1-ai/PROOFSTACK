/**
 * SMTP delivery test — standalone, no dependency.
 *
 * Runs inside the app container with the deployment's own SMTP settings, so the test
 * exercises the same server, port, TLS mode and credentials the API would use. It prints
 * the server's reply for every step, so a failure names its cause instead of guessing.
 *
 * Usage: node /tmp/smtp-test.js <recipient>
 */
const net = require("node:net");
const tls = require("node:tls");

const to = process.argv[2];
if (!to) {
  console.error("usage: node smtp-test.js <recipient>");
  process.exit(2);
}

const host = process.env.SMTP_HOST;
const port = Number(process.env.SMTP_PORT || "465");
const user = process.env.SMTP_USER;
const pass = process.env.SMTP_PASS;
const secure = process.env.SMTP_SECURE === "true" || port === 465;
const from = process.env.SMTP_FROM || process.env.MAIL_FROM || user;

if (!host || !user || !pass) {
  console.error("missing SMTP_HOST / SMTP_USER / SMTP_PASS in the environment");
  process.exit(2);
}

const log = (line) => console.log(line);

let buffer = "";
let waiter = null;
const ready = [];
let building = null;

function deliver(reply) {
  if (waiter) {
    const r = waiter;
    waiter = null;
    r(reply);
  } else {
    ready.push(reply);
  }
}

function push(chunk) {
  buffer += chunk;
  for (;;) {
    const end = buffer.indexOf("\r\n");
    if (end < 0) return;
    const line = buffer.slice(0, end);
    buffer = buffer.slice(end + 2);
    const m = /^(\d{3})([ -])(.*)$/.exec(line);
    if (!m) continue;
    const code = Number(m[1]);
    const isLast = m[2] === " ";
    const text = m[3] || "";
    if (isLast) {
      const lines = building && building.code === code ? [...building.lines, text] : [text];
      building = null;
      deliver({ code, lines });
      continue;
    }
    if (building && building.code === code) {
      building.lines.push(text);
      continue;
    }
    building = { code, lines: [text] };
  }
}

function next(timeoutMs = 20000) {
  const queued = ready.shift();
  if (queued) return Promise.resolve(queued);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiter = null;
      resolve({ code: 0, lines: ["timed out"] });
    }, timeoutMs);
    waiter = (reply) => {
      clearTimeout(timer);
      resolve(reply);
    };
  });
}

function connect() {
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
      : net.createConnection({ host, port });
    socket.setEncoding("utf8");
    socket.on("data", push);
    socket.on("error", reject);
    socket.once(secure ? "secureConnect" : "connect", () => resolve(socket));
  });
}

function b64(value) {
  return Buffer.from(value, "utf8").toString("base64");
}

(async () => {
  log(`connecting to ${host}:${port} (${secure ? "implicit TLS" : "STARTTLS"})`);
  const socket = await connect();
  const say = async (line) => {
    socket.write(`${line}\r\n`);
    const reply = await next();
    log(`  C: ${line.startsWith("AUTH") ? "AUTH <redacted>" : line}`);
    log(`  S: ${reply.code} ${reply.lines.join(" ")}`);
    return reply;
  };

  const greeting = await next();
  log(`  S: ${greeting.code} ${greeting.lines.join(" ")}`);
  if (greeting.code !== 220) throw new Error(`greeting refused: ${greeting.code}`);

  const helo = process.env.SMTP_HELO || "proofcore.online";
  const ehlo = await say(`EHLO ${helo}`);
  if (ehlo.code !== 250) throw new Error(`EHLO refused: ${ehlo.code}`);

  const caps = ehlo.lines.join(" ").toUpperCase();
  const authLine = caps.split(" AUTH ")[1] || "";
  if (/PLAIN/.test(authLine)) {
    const auth = await say(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`);
    if (auth.code !== 235) throw new Error(`AUTH refused: ${auth.code} ${auth.lines.join(" ")}`);
  } else if (/LOGIN/.test(authLine)) {
    const start = await say("AUTH LOGIN");
    if (start.code !== 334) throw new Error(`AUTH LOGIN refused: ${start.code}`);
    const u = await say(b64(user));
    if (u.code !== 334) throw new Error(`username refused: ${u.code}`);
    const p = await say(b64(pass));
    if (p.code !== 235) throw new Error(`password refused: ${p.code} ${p.lines.join(" ")}`);
  } else {
    throw new Error("server offers no AUTH mechanism");
  }

  const envelopeFrom = (from.match(/<([^>]+)>/) || [null, from])[1];
  const mailFrom = await say(`MAIL FROM:<${envelopeFrom}>`);
  if (mailFrom.code !== 250) throw new Error(`sender refused: ${mailFrom.code}`);

  const rcpt = await say(`RCPT TO:<${to}>`);
  if (rcpt.code !== 250 && rcpt.code !== 251) {
    throw new Error(`recipient refused: ${rcpt.code} ${rcpt.lines.join(" ")}`);
  }

  const data = await say("DATA");
  if (data.code !== 354) throw new Error(`DATA refused: ${data.code}`);

  const stamp = new Date().toUTCString();
  const mime = [
    `From: ${from}`,
    `To: ${to}`,
    "Subject: PROOFCORE — test d'envoi SMTP",
    `Date: ${stamp}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="utf-8"',
    "Content-Transfer-Encoding: 8bit",
    "",
    "Ce message est un test réel du transport SMTP de PROOFCORE.",
    "",
    `Serveur : ${host}:${port} (${secure ? "TLS implicite" : "STARTTLS"})`,
    `Expéditeur authentifié : ${user}`,
    `Destinataire : ${to}`,
    `Horodatage : ${stamp}`,
    "",
    "Si vous lisez ceci, la chaîne d'envoi fonctionne de bout en bout.",
  ].join("\r\n");

  const stuffed = mime
    .split("\r\n")
    .map((line) => (line.startsWith(".") ? `.${line}` : line))
    .join("\r\n");
  socket.write(`${stuffed}\r\n.\r\n`);
  const accepted = await next();
  log(`  S: ${accepted.code} ${accepted.lines.join(" ")}`);
  if (accepted.code !== 250) throw new Error(`message rejected: ${accepted.code}`);

  await say("QUIT").catch(() => undefined);
  socket.end();
  log("");
  log(`RESULT: DELIVERED — ${accepted.lines.join(" ")}`);
})().catch((error) => {
  log("");
  log(`RESULT: FAILED — ${error.message}`);
  process.exit(1);
});
