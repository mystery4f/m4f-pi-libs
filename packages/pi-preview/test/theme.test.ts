import { describe, expect, it } from "vitest";
import { assertWidths, makeTheme, PALETTE, visibleWidth } from "../src/theme.js";

describe("theme", () => {
  it("builds the same 24-bit ANSI sequences the panel paints with", () => {
    const theme = makeTheme();
    expect(theme.fg("accent", "x")).toBe("\u001b[38;2;206;129;213mx\u001b[39m");
    expect(theme.bg("selectedBg", "x")).toBe("\u001b[48;2;52;45;71mx\u001b[49m");
  });

  it("ignores unknown colours and empty text", () => {
    const theme = makeTheme();
    expect(theme.fg("no-such-token", "x")).toBe("x");
    expect(theme.fg("accent", "")).toBe("");
  });

  it("counts a coloured glyph as one column", () => {
    const theme = makeTheme();
    expect(visibleWidth(theme.fg("accent", "●"))).toBe(1);
    expect(() => assertWidths(theme)).not.toThrow();
    expect(() => assertWidths({ fg: () => "xx" })).toThrow("coloured glyph counted as 2 columns");
  });

  it("keeps the palette public and stable", () => {
    expect(PALETTE.accent).toBe("#ce81d5");
    expect(PALETTE.customMessageBg).toBe("#2f2538");
  });
});
