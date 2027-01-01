import { describe, expect, it } from "vitest";
import { padEndToWidth, stripAnsi, truncateToWidth, visibleWidth } from "../src/ui/index.js";

describe("text measurement", () => {
  it("measures ASCII and ignores ANSI styling", () => {
    expect(visibleWidth("hello")).toBe(5);
    expect(stripAnsi("\x1b[31mred\x1b[0m")).toBe("red");
    expect(visibleWidth("\x1b[31mred\x1b[0m")).toBe(3);
  });

  it("counts wide CJK and emoji characters as two columns", () => {
    expect(visibleWidth("面板")).toBe(4);
    expect(visibleWidth("A面板B")).toBe(6);
    expect(visibleWidth("a\u0301")).toBe(1);
  });

  it("truncates to a width with an ellipsis and keeps SGR codes", () => {
    expect(truncateToWidth("hello world", 8)).toBe("hello w…");
    expect(truncateToWidth("short", 8)).toBe("short");
    expect(truncateToWidth("anything", 0)).toBe("");
    const styled = "\x1b[32mhello world\x1b[0m";
    const cut = truncateToWidth(styled, 8);
    expect(cut.startsWith("\x1b[32m")).toBe(true);
    expect(cut.endsWith("\x1b[0m")).toBe(true);
    expect(visibleWidth(cut)).toBeLessThanOrEqual(8);
    expect(stripAnsi(cut)).toBe("hello w…");
    expect(truncateToWidth("面板面板", 5)).toBe("面板…");
  });

  it("pads styled text to the requested visible width", () => {
    const padded = padEndToWidth("\x1b[1mab\x1b[0m", 5);
    expect(padded).toBe("\x1b[1mab\x1b[0m   ");
    expect(visibleWidth(padded)).toBe(5);
    expect(padEndToWidth("abcdef", 3)).toBe("abcdef");
  });
});
