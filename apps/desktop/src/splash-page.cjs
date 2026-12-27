/**
 * The launch screen.
 *
 * The account check and the engine take a moment on a cold machine; without a window the app
 * looks like it did nothing. The page is local, needs no network, and is replaced the
 * instant the real window is ready.
 */
const { pageCss, SHAPES, WORD, shape } = require("./theme.cjs");

function splashPageHtml() {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<title>PROOFCORE</title>
<style>${pageCss}
body{display:grid;place-content:center;justify-items:center;gap:30px;overflow:hidden;user-select:none;-webkit-app-region:drag;border:1px solid var(--line-strong)}
.word{width:236px;fill:var(--text);animation:in 500ms var(--out) backwards}
.shapes{display:flex;gap:14px}
.shapes svg{width:20px;fill:var(--red);animation:turn 1.8s calc(var(--i)*130ms) var(--out) infinite both}
p{margin:0;color:var(--soft);font-size:14px;animation:in 500ms 90ms var(--out) backwards}
@keyframes in{from{opacity:0;transform:translateY(6px)}}
@keyframes turn{0%,70%,100%{opacity:.35;transform:none}25%{opacity:1;transform:translateY(-6px)}}
</style></head><body>
${WORD}
<div class="shapes" aria-hidden="true">${SHAPES.map((_, i) => shape(i).replace("<svg", `<svg style="--i:${i}"`)).join("")}</div>
<p role="status">Ouverture de votre espace…</p>
</body></html>`;
}

module.exports = { splashPageHtml };
