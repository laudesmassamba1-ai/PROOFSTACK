/**
 * The screen someone sees when they cannot use the app yet.
 *
 * A local page, not a redirect to the site: the app has to be able to explain itself with no
 * network. The browser is the first way in because it works for every account, including the
 * ones made with Google or GitHub, which have no password to type here.
 */
const { pageCss, SHAPES, WORD, shape } = require("./theme.cjs");

const REASONS = {
  "no-session": {
    title: "Connectez-vous",
    body: "Une seule fois. Vos outils tournent ensuite sur cette machine, même sans internet.",
  },
  "server-changed": {
    title: "Reconnectez-vous une fois",
    body: "PROOFCORE est maintenant sur proofcore.online. L'ancienne session ne fonctionne plus à cette adresse.",
  },
  expired: {
    title: "Votre session a expiré",
    body: "Reconnectez-vous pour reprendre. Vos sites, vos rapports et vos réglages n'ont pas bougé.",
  },
  revoked: {
    title: "Session refusée par le site",
    body: "Elle a été fermée ou n'est plus valable. Reconnectez-vous, ou utilisez un autre compte.",
  },
};

/** Kept as a function of the state so the page never shows a stale reason. */
function loginPageHtml(state, options = {}) {
  const site = options.site ?? "https://proofcore.online";
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
    );
  const reason = REASONS[state?.reason] ?? REASONS["no-session"];

  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>PROOFCORE · connexion</title>
<style>${pageCss}
body{display:grid;grid-template-columns:minmax(0,1fr) 300px;overflow:hidden}
main{display:flex;flex-direction:column;justify-content:center;padding:36px 48px;overflow:auto}
main>*{max-width:360px;width:100%}
.word{display:block;width:150px;max-width:150px;fill:var(--text);margin-bottom:34px}
h1{margin:0;font-size:30px;line-height:1.12;letter-spacing:-.025em;font-weight:640;text-wrap:balance}
.lead{margin:10px 0 24px;color:var(--soft)}
button{min-height:44px;padding:0 18px;border:1px solid var(--line-strong);border-radius:10px;background:var(--control);color:var(--text);font:560 15px/1 inherit;font-family:inherit;cursor:pointer;transition:background 160ms var(--out),transform 160ms var(--out)}
button:hover:not(:disabled){background:var(--hover)}
button:active:not(:disabled){transform:scale(.98)}
button:disabled{opacity:.55;cursor:default}
.primary{width:100%;border-color:#d2302a;background:linear-gradient(#c71d18,#aa100d);box-shadow:inset 0 1px 0 rgb(255 255 255 / 22%);color:#fff}
.primary:hover:not(:disabled){background:linear-gradient(#d4231d,#b61310)}
.wide{width:100%}
.link{min-height:0;padding:0;border:0;background:none;color:var(--text);text-decoration:underline;text-underline-offset:3px}
.link:hover:not(:disabled){background:none;color:#fff}
label{display:block;margin-bottom:14px;font-size:14px;font-weight:560}
input{display:block;width:100%;height:44px;margin-top:6px;padding:0 12px;border:1px solid var(--line-strong);border-radius:10px;background:var(--control);color:var(--text);font:400 15px/1 inherit;font-family:inherit}
input:focus{outline:2px solid var(--text);outline-offset:1px}
.stack{display:grid;gap:10px}
.code{margin:0 0 14px;padding:16px;border:1px solid var(--line-strong);border-radius:12px;background:var(--raised);font-size:30px;font-weight:640;letter-spacing:.06em;text-align:center;font-variant-numeric:tabular-nums;user-select:all}
.status{min-height:22px;margin:16px 0 0;color:var(--soft);font-size:14px}
.status.error{color:var(--hot)}
.status.ok{color:var(--good)}
.foot{margin:14px 0 0;color:var(--soft);font-size:14px}
.foot .link{font-size:14px}
[hidden]{display:none !important}
main>section{animation:in 320ms var(--out) backwards}
@keyframes in{from{opacity:0;transform:translateY(8px)}}
aside{position:relative;overflow:hidden;background:var(--raised)}
.disc{position:absolute;left:-10px;top:50%;width:520px;height:520px;border-radius:50%;background:linear-gradient(160deg,#c71d18,#96100d);transform:translateY(-50%);animation:disc 900ms var(--out) backwards}
.set{position:absolute;left:74px;top:50%;display:grid;grid-template-columns:repeat(2,68px);gap:26px;transform:translateY(-50%)}
.set svg{width:68px;fill:#fff;animation:pop 520ms calc(180ms + var(--i)*70ms) var(--out) backwards}
@keyframes disc{from{transform:translate(120px,-50%)}}
@keyframes pop{from{opacity:0;transform:translateY(16px) rotate(-14deg)}}
@media (max-width:720px){body{grid-template-columns:1fr}aside{display:none}}
</style></head>
<body>
<main>
  ${WORD}
  <h1 id="title">${esc(reason.title)}</h1>
  <p class="lead" id="lead">${esc(reason.body)}</p>
  <section id="choose" class="stack">
    <button class="primary" id="browser" type="button">Continuer dans le navigateur</button>
    <button class="wide" id="use-password" type="button">Utiliser mon mot de passe</button>
  </section>
  <section id="waiting" hidden>
    <p class="code" id="code"></p>
    <div class="stack">
      <button class="wide" id="reopen" type="button">Rouvrir la page</button>
      <button class="wide" id="cancel" type="button">Annuler</button>
    </div>
  </section>
  <section id="password-form" hidden>
    <form id="login-form" autocomplete="on">
      <label for="email">Adresse e-mail<input id="email" name="email" type="email" autocomplete="username" required></label>
      <label for="password">Mot de passe<input id="password" name="password" type="password" autocomplete="current-password" required></label>
      <div class="stack">
        <button class="primary" id="login" type="submit">Se connecter</button>
        <button class="wide" id="back" type="button">Autre méthode</button>
      </div>
    </form>
  </section>
  <p class="status" id="status" role="status"></p>
  <p class="foot">Pas encore de compte ? <button class="link" id="site" type="button">Créer un compte</button></p>
</main>
<aside aria-hidden="true"><div class="disc"></div><div class="set">${SHAPES.map((_, i) => shape(i).replace("<svg", `<svg style="--i:${i}"`)).join("")}</div></aside>
<script>
const $ = (id) => document.getElementById(id);
const app = window.proofcoreDesktop;
const first = { title: $('title').textContent, lead: $('lead').textContent };
const say = (text, kind) => { $('status').className = 'status' + (kind ? ' ' + kind : ''); $('status').textContent = text || ''; };
const show = (name, title, lead) => {
  for (const id of ['choose', 'waiting', 'password-form']) $(id).hidden = id !== name;
  $('title').textContent = title || first.title;
  $('lead').textContent = lead || first.lead;
};
const opened = (result) => {
  if (!result || !result.allowed) return false;
  show('', 'Vous êtes connecté', 'Votre espace s\\'ouvre.');
  say('');
  return true;
};
let page = null;
app?.onLoginCode?.((grant) => {
  page = grant.url;
  $('code').textContent = grant.code;
  show('waiting', 'Confirmez dans le navigateur', 'Vérifiez que la page affiche ce code, puis autorisez l\\'application.');
  say('En attente de votre accord…');
});
$('browser').addEventListener('click', async () => {
  $('browser').disabled = true;
  say('Ouverture du navigateur…');
  try {
    const result = await app.loginWithBrowser();
    if (!opened(result)) { show('choose'); say(result?.detail, 'error'); }
  } catch (error) {
    show('choose'); say('La connexion a échoué. Réessayez.', 'error');
  } finally { $('browser').disabled = false; }
});
$('reopen').addEventListener('click', () => page && app.openExternal(page));
$('cancel').addEventListener('click', () => { app.cancelLogin(); show('choose'); say(''); });
$('use-password').addEventListener('click', () => { show('password-form'); say(''); $('email').focus(); });
$('back').addEventListener('click', () => { show('choose'); say(''); });
$('login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('login').disabled = true;
  say('Connexion…');
  try {
    const result = await app.login({ email: $('email').value, password: $('password').value });
    if (!opened(result)) { say(result?.detail || 'Connexion refusée.', 'error'); $('password').focus(); }
  } catch (error) {
    say('La connexion a échoué. Réessayez.', 'error');
  } finally { $('login').disabled = false; }
});
$('site').addEventListener('click', () => app.openExternal(${JSON.stringify(`${site}/register`).replace(/</g, "\\u003c")}));
</script>
</body></html>`;
}

module.exports = { loginPageHtml };
