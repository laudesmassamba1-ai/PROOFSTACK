import { loadFont } from "@remotion/fonts";
import { staticFile } from "remotion";

/** The site's own files, copied into public/fonts by scripts/render.sh. */
const LATIN_EXT =
  "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1E00-1E9F, U+1EF2-1EFF, U+20A0-20AB, U+20AD-20C4";
const LATIN =
  "U+0000-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212";

const face = (
  family: string,
  file: string,
  weight: string,
  unicodeRange: string,
  stretch: string
) =>
  loadFont({
    family,
    url: staticFile(`fonts/${file}.woff2`),
    weight,
    stretch,
    unicodeRange,
  });

// loadFont holds the render until the file is there; nothing to await at module level.
void Promise.all([
  face("Archivo", "archivo-latin-e3a28eade21a", "100 900", LATIN, "62% 125%"),
  face("Archivo", "archivo-latin-ext-5717f3705966", "100 900", LATIN_EXT, "62% 125%"),
  face("Instrument Sans", "instrument-sans-latin-2ee17598a98d", "400 700", LATIN, "100%"),
  face("Instrument Sans", "instrument-sans-latin-ext-c4fcfea41f2c", "400 700", LATIN_EXT, "100%"),
  face("Funnel Display", "funnel-display-latin-c7d6c1438efb", "300 800", LATIN, "100%"),
  face("Funnel Display", "funnel-display-latin-ext-34b6b437e77c", "300 800", LATIN_EXT, "100%"),
  face("Martian Mono", "martian-mono-latin-d0be3a78a854", "100 800", LATIN, "100%"),
]);

export const DISPLAY = '"Funnel Display", sans-serif';
/** The name: the face of a test report. */
export const REPORT = '"Martian Mono", monospace';
/** The example site has its own voice: it is not ours. */
export const SITE = '"Archivo", sans-serif';
export const SANS = '"Instrument Sans", sans-serif';
/** A typed name mixes three scripts: one family per script, taken from the machine. */
export const NAMES = '"Noto Sans", "Noto Sans Arabic", "Noto Sans CJK SC", sans-serif';
