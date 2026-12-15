/**
 * The files a desktop needs in order to show a clickable application: an icon, and the
 * entry that points at it.
 *
 * The icon is the product's mark, the same drawing the site uses, rasterised from the
 * same geometry (`apps/web/src/components/brand/logoGeometry.ts`), so the window, the menu
 * entry, the installer and the browser tab cannot become four different logos. Nothing here
 * is checked in: the desktop icons, the CLI icons and the web icons are all generated from
 * that one file, and regenerating is a build step rather than an artist's afternoon.
 *
 * No image library: coverage is computed from the distance to the mark's outline, and the
 * result is a PNG through `packaging/png.mjs`. That is exact
 * anti-aliasing at any size, and the same bytes on every machine.
 */

import {
  LOGO_COLORS,
  LOGO_VIEWBOX,
  logoDistance,
} from "../apps/web/src/components/brand/logoGeometry.ts";
import { encodeIco, encodePng } from "./png.mjs";

/** How much of the tile the mark's square spans. At 16 px, 0.75 is 12 whole pixels. */
const MARK_SPAN = 0.75;

/** Corner radius of the tile, as a fraction of the side. iOS uses 22 %, and so do we. */
const TILE_RADIUS = 0.22;

/** Parse `#rrggbb` once; the rasteriser is called in a hot loop. */
function rgb(hex) {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

const INK = rgb(LOGO_COLORS.ink);
const PAPER = rgb(LOGO_COLORS.paper);

/** Coverage of a rounded rectangle, soft over one pixel so the corners are not staircases. */
function plateCoverage(px, py, size, radius) {
  const inset = 0.5;
  const x0 = inset;
  const y0 = inset;
  const x1 = size - inset;
  const y1 = size - inset;
  if (px < x0 - 1 || py < y0 - 1 || px > x1 + 1 || py > y1 + 1) return 0;
  // Distance to the rounded-rect boundary, negative inside.
  const halfW = (x1 - x0) / 2;
  const halfH = (y1 - y0) / 2;
  const cx = x0 + halfW;
  const cy = y0 + halfH;
  const qx = Math.abs(px - cx) - (halfW - radius);
  const qy = Math.abs(py - cy) - (halfH - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  const distance = outside + inside - radius;
  return Math.max(0, Math.min(1, 0.5 - distance));
}

/**
 * Rasterise the mark onto an ink tile.
 *
 * @param {number} size            side of the square, in pixels
 * @param {object} [options]
 * @param {number} [options.span]  fraction of the tile the mark spans (0.54 for a round crop)
 * @param {number} [options.radius] corner radius as a fraction; 0 for a full-bleed tile
 * @param {boolean} [options.transparent] drop the tile and keep only the mark
 */
export function markPixels(size, options = {}) {
  const { span = MARK_SPAN, radius = TILE_RADIUS, transparent = false } = options;
  const scale = (size * span) / LOGO_VIEWBOX;
  const offset = (size - LOGO_VIEWBOX * scale) / 2;
  const pixels = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const ux = (x + 0.5 - offset) / scale;
      const uy = (y + 0.5 - offset) / scale;
      const mark = Math.max(0, Math.min(1, 0.5 - logoDistance(ux, uy) * scale));
      let plate = 1;
      if (transparent) plate = 0;
      else if (radius > 0) plate = plateCoverage(x + 0.5, y + 0.5, size, size * radius);
      const alpha = Math.max(plate, mark);
      if (alpha === 0) continue;
      const cell = (y * size + x) * 4;
      // On the tile the edge of the mark is a blend of the two tones; without a tile it is
      // the mark's own tone, fading out.
      const blend = transparent ? 1 : mark;
      for (let channel = 0; channel < 3; channel += 1) {
        pixels[cell + channel] = Math.round(INK[channel] + (PAPER[channel] - INK[channel]) * blend);
      }
      pixels[cell + 3] = Math.round(alpha * 255);
    }
  }
  return { width: size, height: size, pixels };
}

/**
 * A square icon PNG: the mark on an ink tile.
 *
 * Used by the desktop window, the Linux menu entry, the CLI installers and the web icons
 * alike, so `iconPng(512)` in `public/` and `iconPng(512)` in `build/` are the same image.
 */
export function iconPng(size = 256, options = {}) {
  return encodePng(markPixels(size, options));
}

/** Windows wants an .ico; `encodeIco` wraps PNG entries, so one rasteriser covers both. */
export function iconIco(sizes = [16, 24, 32, 48, 64, 128, 256]) {
  return encodeIco(sizes.map((size) => ({ size, png: iconPng(size) })));
}

/** Quotes one argument the way a desktop entry's Exec key requires. */
export function desktopQuote(argument) {
  if (!/[\s"'\\$`]/.test(argument)) return argument;
  return `"${argument.replace(/(["\\$`])/g, "\\$1")}"`;
}

export function desktopEntry(entry) {
  const lines = ["[Desktop Entry]", "Type=Application", "Version=1.5", `Name=${entry.name}`];
  if (entry.comment) lines.push(`Comment=${entry.comment}`);
  lines.push(
    `Exec=${entry.exec}`,
    `Icon=${entry.icon}`,
    `Terminal=${entry.terminal ? "true" : "false"}`
  );
  if (entry.categories) lines.push(`Categories=${entry.categories}`);
  lines.push("StartupNotify=true", "StartupWMClass=proofcore");
  for (const [key, value] of Object.entries(entry.extra ?? {})) lines.push(`${key}=${value}`);
  if (entry.desktopActions?.length) {
    // Named actions become right-click items on the icon: one icon, both faces of the app.
    lines.push(`Actions=${entry.desktopActions.map((item) => `${item.id};`).join("")}`);
  }
  for (const action of entry.desktopActions ?? []) {
    lines.push("", `[Desktop Action ${action.id}]`, `Name=${action.name}`, `Exec=${action.exec}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * The shell script an icon launches on Windows.
 *
 * A shortcut cannot ask "use Windows Terminal if it exists", so this little wrapper does:
 * a syntax-highlighted, resizable terminal when the machine has one, a plain console when
 * it does not. `%*` passes arguments through, so the shortcut can be used as a launcher for
 * a specific command if someone wants that later.
 */
export function windowsLauncherScript() {
  return [
    "@echo off",
    "setlocal",
    'set "PROOFCORE_BIN=%~dp0proofcore.exe"',
    'if not exist "%PROOFCORE_BIN%" set "PROOFCORE_BIN=proofcore"',
    "where wt.exe >nul 2>nul",
    "if %ERRORLEVEL%==0 (",
    '  start "" wt.exe -w 0 new-tab --title PROOFCORE "%PROOFCORE_BIN%" %*',
    "  exit /b 0",
    ")",
    'start "" cmd.exe /k ""%PROOFCORE_BIN%" %*"',
    "exit /b 0",
    "",
  ].join("\r\n");
}
