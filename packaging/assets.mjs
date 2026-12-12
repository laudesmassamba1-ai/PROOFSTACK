/**
 * The files a desktop needs in order to show a clickable application: an icon, and the
 * entry that points at it.
 *
 * The icon is the product's mark — the same four arms the site uses, rasterised from the
 * same geometry (`apps/web/src/components/brand/logoGeometry.ts`), so the window, the menu
 * entry, the installer and the browser tab cannot become four different logos. Nothing here
 * is checked in: the desktop icons, the CLI icons and the web icons are all generated from
 * that one file, and regenerating is a build step rather than an artist's afternoon.
 *
 * No image library: a stroke is a chain of capsules, coverage is computed from the distance
 * to the segment, and the result is a PNG through `packaging/png.mjs`. That is exact
 * anti-aliasing at any size, and the same bytes on every machine.
 */

import {
  LOGO_COLORS,
  LOGO_VIEWBOX,
  logoArms,
  logoStrokeWidth,
} from "../apps/web/src/components/brand/logoGeometry.ts";
import { encodeIco, encodePng } from "./png.mjs";

/** How much of the tile the mark spans, as a fraction. The source plate used 0.72. */
const MARK_SPAN = 0.84;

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

/** Distance from a point to a segment: the capsule radius test, in one expression. */
function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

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
 * @param {number} [options.span]  fraction of the tile the mark spans (0.7 for maskable safe zones)
 * @param {number} [options.padding] extra inset, as a fraction of the side
 * @param {boolean} [options.transparent] drop the tile and keep only the mark
 */
export function markPixels(size, options = {}) {
  const { span = MARK_SPAN, padding = 0, transparent = false } = options;
  const strokeWidth = logoStrokeWidth(undefined, size);
  const scale = (size * span) / LOGO_VIEWBOX;
  const offset = (size - LOGO_VIEWBOX * scale) / 2;
  // Each arm is one capsule per sampled segment. 16 per cubic is plenty up to 256 px and
  // keeps a 512 px icon under a second; the 1024 px desktop icon gets 24.
  const arms = logoArms(size >= 256 ? 24 : 16).map(({ points }) =>
    points.map(([x, y]) => [offset + x * scale, offset + y * scale])
  );
  const half = (strokeWidth * scale) / 2;
  const radius = size * TILE_RADIUS;
  const pixels = Buffer.alloc(size * size * 4);
  const markShift = padding * size;
  /** Per-pixel stroke coverage, accumulated as a max over every capsule. */
  const cover = new Float32Array(size * size);

  // Segments outer, pixels inner, and only the pixels a capsule can reach: the whole point
  // of a capsule is that its support is a box. This is what keeps the 1024 px icon a build
  // step instead of a coffee break.
  for (const points of arms) {
    for (let index = 1; index < points.length; index += 1) {
      const a = points[index - 1];
      const b = points[index];
      if (a === undefined || b === undefined) continue;
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - half - 1));
      const x1 = Math.min(size - 1, Math.ceil(Math.max(a[0], b[0]) + half + 1));
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - half - 1));
      const y1 = Math.min(size - 1, Math.ceil(Math.max(a[1], b[1]) + half + 1));
      for (let y = y0; y <= y1; y += 1) {
        for (let x = x0; x <= x1; x += 1) {
          const cell = y * size + x;
          if (cover[cell] === 1) continue;
          const distance = distanceToSegment(x + 0.5, y + 0.5, a[0], a[1], b[0], b[1]);
          const value = Math.min(1, half + 0.5 - distance);
          if (value > (cover[cell] ?? 0)) cover[cell] = value;
        }
      }
    }
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = y * size + x;
      const mark = cover[cell] ?? 0;
      const plate = transparent
        ? 0
        : plateCoverage(x + 0.5 - markShift, y + 0.5 - markShift, size - markShift * 2, radius);
      if (mark === 0 && plate === 0) continue;
      // The mark is drawn ON the plate, so any coverage wins. Comparing the two
      // coverages (`mark > plate`) never selected the mark: inside the tile the plate is
      // fully covered (1), and a stroke's coverage also tops out at 1, so the comparison
      // was false everywhere and every icon came out as a plain ink square. A threshold
      // is the honest test — a pixel belongs to the mark when the stroke covers it.
      const onMark = mark > 0.5;
      const colour = onMark ? PAPER : INK;
      const offset4 = cell * 4;
      pixels[offset4] = colour[0];
      pixels[offset4 + 1] = colour[1];
      pixels[offset4 + 2] = colour[2];
      // Alpha: the plate's coverage, lifted to 1 where the stroke is solid, so the mark's
      // own anti-aliased edge does not punch a translucent hole in the tile.
      pixels[offset4 + 3] = Math.round(Math.min(1, Math.max(plate, mark)) * 255);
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
