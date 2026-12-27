/**
 * Sign-in through the person's own browser.
 *
 * An account made with Google or GitHub has no password, so the email form can never open
 * the app for it. This uses the same grant as `proofcore login`: the site hands out a short
 * code, the person approves it on a page where they are already signed in, and the app
 * receives its own session. No password goes through the app.
 */

const { SESSION_COOKIE, readSetCookie } = require("./sign-in.cjs");

const defaultPost = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }).then(async (response) => ({
    status: response.status,
    headers: Object.fromEntries(response.headers.entries()),
    body: await response.text(),
  }));

const read = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

/**
 * @param {object} input
 * @param {string} input.apiUrl
 * @param {(grant: {code: string, url: string}) => void} input.onCode  shows the code, opens the page
 * @param {() => boolean} [input.cancelled]
 * @param {(ms: number) => Promise<void>} [input.sleep]
 * @param {Function} [input.post]  injectable for tests
 * @returns {Promise<{ok: true, session: object} | {ok: false, detail: string, code: string}>}
 */
async function signInWithBrowser(input) {
  const post = input.post ?? defaultPost;
  const sleep = input.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const cancelled = input.cancelled ?? (() => false);
  const base = input.apiUrl.replace(/\/+$/, "");
  const send = (path, payload) =>
    post(`${base}${path}`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

  let started;
  try {
    started = await send("/api/auth/device/start", { clientName: "PROOFCORE desktop" });
  } catch {
    return {
      ok: false,
      code: "network",
      detail: "Le site est injoignable. Vérifiez votre connexion, puis réessayez.",
    };
  }
  if (started.status === 429) {
    return {
      ok: false,
      code: "rate-limited",
      detail: "Trop de tentatives. Attendez quelques minutes avant de réessayer.",
    };
  }
  const grant = read(started.body);
  if (started.status >= 300 || !grant?.deviceCode || !grant.userCode || !grant.verificationUrl) {
    return {
      ok: false,
      code: "server",
      detail: "Le site n'a pas répondu correctement. Réessayez.",
    };
  }

  const url = new URL(grant.verificationUrl);
  url.searchParams.set("code", grant.userCode);
  input.onCode({ code: grant.userCode, url: url.toString() });

  let wait = Math.max(Number(grant.interval) || 5, 1) * 1000;
  let left = (Number(grant.expiresIn) || 600) * 1000;
  while (left > 0) {
    await sleep(wait);
    left -= wait;
    if (cancelled()) return { ok: false, code: "cancelled", detail: "" };
    let answer;
    try {
      answer = await send("/api/auth/device/token", { deviceCode: grant.deviceCode });
    } catch {
      continue; // A cut connection does not cancel a request the person may be approving.
    }
    if (answer.status === 200) {
      const body = read(answer.body);
      const cookie = readSetCookie(answer.headers, SESSION_COOKIE);
      if (!cookie || !body?.user?.email) {
        return { ok: false, code: "server", detail: "Le site n'a pas renvoyé de session." };
      }
      return {
        ok: true,
        session: {
          apiUrl: base,
          cookie: `${SESSION_COOKIE}=${cookie}`,
          email: body.user.email,
          savedAt: new Date().toISOString(),
          ...(body.session?.expiresAt ? { expiresAt: body.session.expiresAt } : {}),
        },
      };
    }
    const reason = read(answer.body)?.error?.code;
    if (answer.status === 403) {
      return { ok: false, code: "denied", detail: "La demande a été refusée dans le navigateur." };
    }
    if (answer.status === 429) wait += 2000;
    else if (reason === "invalid_grant" || reason === "expired_token") break;
  }
  return { ok: false, code: "expired", detail: "Le code a expiré. Recommencez." };
}

module.exports = { signInWithBrowser };
