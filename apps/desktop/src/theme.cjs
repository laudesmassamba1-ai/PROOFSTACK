/**
 * The look of the pages the desktop draws itself, before the interface is loaded.
 *
 * Values copied from the workspace (`--ws-*` in apps/web/src/styles/studio.css), so opening
 * the app does not look like passing through another product. A test keeps them in step.
 */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

let font = "";
try {
  const data = readFileSync(join(__dirname, "fonts", "instrument-sans.woff2")).toString("base64");
  font = `@font-face{font-family:"Instrument Sans";font-weight:400 700;src:url(data:font/woff2;base64,${data}) format("woff2")}`;
} catch {
  // The system font is a correct fallback.
}

const pageCss = `${font}
:root{
  --bg:#0d0e0d;--raised:#151715;--control:#1d201d;--hover:#282c28;
  --line:rgb(238 240 236 / 9%);--line-strong:rgb(238 240 236 / 20%);
  --text:#f1f3ef;--soft:#b4bab1;--red:#b3120f;--hot:#ff7a64;--good:#7fd0a0;
  --out:cubic-bezier(.23,1,.32,1);
}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 "Instrument Sans",ui-sans-serif,system-ui,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
::selection{background:var(--red);color:#fff}
:focus-visible{outline:2px solid var(--text);outline-offset:2px}
@media (prefers-reduced-motion:reduce){
  *,*::before,*::after{animation-duration:.01ms !important;animation-delay:0s !important;animation-iteration-count:1 !important;transition-duration:.01ms !important}
}
`;

/** The five module shapes, as in apps/web/src/components/brand/ModuleShape.tsx. */
const SHAPES = [
  "M50 6a44 44 0 1 1 0 88a44 44 0 1 1 0-88Z",
  "M6 94V50a44 44 0 0 1 88 0v44H68V50a18 18 0 0 0-36 0v44Z",
  "M8 92V8a84 84 0 0 1 84 84Z",
  "M50 10 96 90H4Z",
  "M4 34h92v32H4Z",
];
const shape = (index) =>
  `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${SHAPES[index]}"/></svg>`;

/** The word logo, as in apps/web/public/brand/word-dark.svg. */
const WORD = `<svg class="word" viewBox="0 0 807 108" role="img" aria-label="PROOFCORE"><path d="M0 0h24v100h-24zM28 0h8a32 32 0 0 1 0 64h-8z"/><path transform="translate(77)" d="M0 0h24v100h-24zM28 0h8a32 32 0 0 1 0 64h-8zM28 68a42 32 0 0 1 42 32h-42z"/><path transform="translate(156)" d="M50 0a50 50 0 0 1 0 100a50 50 0 0 1 0 -100z"/><path transform="translate(265)" d="M50 0a50 50 0 0 1 0 100a50 50 0 0 1 0 -100z"/><path transform="translate(374)" d="M0 0h24v100h-24zM28 0h36v24h-36zM28 38h28v24h-28z"/><path transform="translate(447)" d="M50 0a50 50 0 0 0 0 100zM54 .16a50 50 0 0 1 37.5 22.1L54 40zM54 99.84a50 50 0 0 0 37.5 -22.1L54 60z"/><path transform="translate(547) scale(0.4808) translate(-16 -16)" d="M112 128V223.69A104 104 0 0 1 16.31 128ZM112 112V16.31A104 104 0 0 0 16.31 112ZM128 112V16.31A104 104 0 0 1 223.69 112ZM128 128L166 240L184 184L240 166Z"/><path transform="translate(664)" d="M0 0h24v100h-24zM28 0h8a32 32 0 0 1 0 64h-8zM28 68a42 32 0 0 1 42 32h-42z"/><path transform="translate(743)" d="M0 0h24v100h-24zM28 0h36v24h-36zM28 38h30v24h-30zM28 76h36v24h-36z"/></svg>`;

module.exports = { pageCss, SHAPES, WORD, shape };
