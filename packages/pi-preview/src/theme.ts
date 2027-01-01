/**
 * The palette the previews paint with, and the ANSI theme the Pi panel colours
 * itself through.
 *
 * `TasksPanel` only ever asks for the tokens below, so a fake theme is enough
 * to render it outside pi — no terminal, no pi runtime.
 */

export const PALETTE = {
  text: "#e2e2e4",
  muted: "#a6a8b0",
  dim: "#7e808c",
  accent: "#ce81d5",
  borderMuted: "#514b63",
  borderAccent: "#8d7be8",
  success: "#9fd68c",
  error: "#f38b8b",
  warning: "#f5c26b",
  selectedBg: "#342d47",
  // The panel a detach card paints itself on: the host's `toolPendingBg` slot.
  toolPendingBg: "#35303f",
  // The panel the host paints behind a message card (custom-message.js); a copy
  // of pi's own `violet` slot, so a card shot here matches the transcript.
  customMessageBg: "#2f2538",
  // The user-message block in the pi transcript.
  userBg: "#242a56",
} as const;

export type Palette = Record<keyof typeof PALETTE, string>;
export type PaletteColor = keyof typeof PALETTE | (string & {});

export interface Theme {
  fg: (colour: PaletteColor, text: string) => string;
  bg: (colour: PaletteColor, text: string) => string;
  bold: (text: string) => string;
  italic: (text: string) => string;
  underline: (text: string) => string;
  inverse: (text: string) => string;
  strikethrough: (text: string) => string;
}

const rgb = (hex: string): [number, number, number] => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};

/** A 24-bit ANSI theme object shaped like the one pi hands to a panel. */
export function makeTheme(palette: Palette = PALETTE): Theme {
  return {
    fg: (colour, text) => {
      const value = palette[colour as keyof Palette];
      if (value === undefined || text === "") return text;
      const [r, g, b] = rgb(value);
      return `\u001b[38;2;${r};${g};${b}m${text}\u001b[39m`;
    },
    bg: (colour, text) => {
      const value = palette[colour as keyof Palette];
      if (value === undefined || text === "") return text;
      const [r, g, b] = rgb(value);
      return `\u001b[48;2;${r};${g};${b}m${text}\u001b[49m`;
    },
    bold: (text) => `\u001b[1m${text}\u001b[22m`,
    italic: (text) => `\u001b[3m${text}\u001b[23m`,
    underline: (text) => `\u001b[4m${text}\u001b[24m`,
    inverse: (text) => `\u001b[7m${text}\u001b[27m`,
    strikethrough: (text) => `\u001b[9m${text}\u001b[29m`,
  };
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: strips ANSI SGR colour sequences on purpose
const ANSI = /\u001b\[[0-9;]*m/g;

/**
 * Print width of a string, ignoring ANSI sequences. This is intentionally a
 * small local implementation: the preview package must not depend on a
 * terminal runtime just to check one glyph.
 */
export function visibleWidth(text: string): number {
  let width = 0;
  for (const char of text.replace(ANSI, "")) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0 || (code >= 0x7f && code < 0xa0)) continue;
    if (
      code >= 0x1100 &&
      (code <= 0x115f ||
        code === 0x2329 ||
        code === 0x232a ||
        (code >= 0x2e80 && code <= 0xa4cf) ||
        (code >= 0xac00 && code <= 0xd7a3) ||
        (code >= 0xf900 && code <= 0xfaff) ||
        (code >= 0xfe10 && code <= 0xfe19) ||
        (code >= 0xfe30 && code <= 0xfe6f) ||
        (code >= 0xff00 && code <= 0xff60) ||
        (code >= 0xffe0 && code <= 0xffe6) ||
        (code >= 0x1f300 && code <= 0x1f64f) ||
        (code >= 0x1f900 && code <= 0x1f9ff) ||
        (code >= 0x20000 && code <= 0x3fffd))
    ) {
      width += 2;
    } else {
      width += 1;
    }
  }
  return width;
}

/** Fail loudly when a coloured glyph is counted as wider than one column. */
export function assertWidths(theme: Pick<Theme, "fg">): void {
  const probe = theme.fg("accent", "●");
  if (visibleWidth(probe) !== 1) {
    throw new Error(`coloured glyph counted as ${String(visibleWidth(probe))} columns`);
  }
}
