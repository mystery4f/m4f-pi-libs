/**
 * Terminal text measurement: ANSI-aware visible width, truncation and padding.
 * Kept dependency-free; wide-character coverage follows common CJK/emoji ranges.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */

const ESC = String.fromCharCode(0x1b);
const ANSI_PATTERN = new RegExp(`${ESC}\\[[0-9;]*m`, "g");
const ANSI_AT_START = new RegExp(`^${ESC}\\[[0-9;]*m`);

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

function isZeroWidth(codePoint: number): boolean {
  return (
    (codePoint >= 0x0300 && codePoint <= 0x036f) ||
    (codePoint >= 0x200b && codePoint <= 0x200f) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    (codePoint >= 0xfe20 && codePoint <= 0xfe2f)
  );
}

function isWide(codePoint: number): boolean {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x115f) ||
    (codePoint >= 0x2e80 && codePoint <= 0x303e) ||
    (codePoint >= 0x3041 && codePoint <= 0x33ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xa000 && codePoint <= 0xa4cf) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
    (codePoint >= 0xff00 && codePoint <= 0xff60) ||
    (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
    (codePoint >= 0x1f300 && codePoint <= 0x1f64f) ||
    (codePoint >= 0x1f900 && codePoint <= 0x1f9ff) ||
    (codePoint >= 0x20000 && codePoint <= 0x3fffd)
  );
}

function charWidth(codePoint: number): number {
  if (codePoint === 0 || codePoint < 32 || (codePoint >= 0x7f && codePoint < 0xa0)) return 0;
  if (isZeroWidth(codePoint)) return 0;
  if (isWide(codePoint)) return 2;
  return 1;
}

/** Visible columns a string occupies in a terminal, ignoring SGR sequences. */
export function visibleWidth(text: string): number {
  let width = 0;
  for (const ch of stripAnsi(text)) width += charWidth(ch.codePointAt(0) ?? 0);
  return width;
}

/**
 * Cut a string to at most `width` visible columns. ANSI SGR sequences inside
 * the kept prefix survive; when anything was cut, an ellipsis and a reset are
 * appended.
 */
export function truncateToWidth(text: string, width: number, ellipsis = "…"): string {
  if (width <= 0) return "";
  if (visibleWidth(text) <= width) return text;
  const ellipsisWidth = visibleWidth(ellipsis);
  const tail = ellipsisWidth < width ? ellipsis : "";
  const budget = width - (tail === "" ? 0 : ellipsisWidth);
  let out = "";
  let used = 0;
  let index = 0;
  let sawAnsi = false;
  while (index < text.length) {
    const rest = text.slice(index);
    const ansi = ANSI_AT_START.exec(rest);
    if (ansi !== null) {
      out += ansi[0];
      sawAnsi = true;
      index += ansi[0].length;
      continue;
    }
    const codePoint = text.codePointAt(index) ?? 0;
    const ch = String.fromCodePoint(codePoint);
    const pieceWidth = charWidth(codePoint);
    if (used + pieceWidth > budget) break;
    out += ch;
    used += pieceWidth;
    index += ch.length;
  }
  return `${out}${tail}${tail !== "" && sawAnsi ? "\x1b[0m" : ""}`;
}

/** Pad a (possibly ANSI-styled) string with spaces to `width` visible columns. */
export function padEndToWidth(text: string, width: number): string {
  return text + " ".repeat(Math.max(0, width - visibleWidth(text)));
}
