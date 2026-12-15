const ESC = String.fromCharCode(27);
const ANSI = new RegExp(`${ESC}\\[[0-9;]*[A-Za-z]`, "g");
const SGR_LINE = new RegExp(`^${ESC}\\[[0-9;]*m`);
const ANSI_ANYWHERE = new RegExp(`^${ESC}\\[[0-9;]*[A-Za-z]`);

export function visibleWidth(text: string): number {
  return text.replace(ANSI, "").length;
}

/** The line without its SGR sequences: what a hit test needs to count columns. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI, "");
}

/**
 * Hard-wraps a coloured line to `width` visible columns, carrying the active SGR sequence
 * across the break so a colour never bleeds into the next line or dies mid-word.
 */
export function wrapAnsi(line: string, width: number): string[] {
  if (width <= 0) return [line];
  if (visibleWidth(line) <= width) return [line];
  const out: string[] = [];
  let current = "";
  let visible = 0;
  let sgr = "";
  let index = 0;
  while (index < line.length) {
    const rest = line.slice(index);
    const sequence = SGR_LINE.exec(rest);
    if (sequence) {
      current += sequence[0];
      sgr = sequence[0] === `${ESC}[0m` ? "" : `${sgr}${sequence[0]}`;
      index += sequence[0].length;
      continue;
    }
    const char = line[index] ?? "";
    if (visible === width) {
      out.push(sgr ? `${current}${ESC}[0m` : current);
      current = sgr;
      visible = 0;
    }
    current += char;
    visible += 1;
    index += 1;
  }
  out.push(current);
  return out;
}

export function truncateVisible(text: string, width: number): string {
  if (width <= 0) return "";
  if (visibleWidth(text) <= width) return text;
  let result = "";
  let counted = 0;
  const limit = Math.max(0, width - 1);
  for (let index = 0; index < text.length && counted < limit; index += 1) {
    const sequence = ANSI_ANYWHERE.exec(text.slice(index));
    if (sequence) {
      result += sequence[0];
      index += sequence[0].length - 1;
      continue;
    }
    result += text[index];
    counted += 1;
  }
  return `${result}${ESC}[0m…`;
}

export function padVisible(text: string, width: number): string {
  const visible = visibleWidth(text);
  return visible >= width ? text : `${text}${" ".repeat(width - visible)}`;
}
