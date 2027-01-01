import { describe, expect, it } from "vitest";
import {
  cropBlankLines,
  diffFrameText,
  formatFrameDiff,
  formatFrames,
  isBlankLine,
  parseFrameText,
  stripAnsi,
} from "../src/snapshots.js";

describe("snapshots", () => {
  it("round-trips frames with blank rows and strips ANSI", () => {
    const text = formatFrames([
      { label: "one", lines: ["\u001b[31mred\u001b[39m", "", "tail"] },
      { label: "two", lines: ["x"] },
    ]);
    expect(text).toContain("===== one (3 rows) =====");
    expect(parseFrameText(text)).toEqual([
      { label: "one", lines: ["red", "", "tail"] },
      { label: "two", lines: ["x"] },
    ]);
  });

  it("names changed, added and removed frames", () => {
    const before = formatFrames([
      { label: "same", lines: ["a"] },
      { label: "changed", lines: ["a"] },
      { label: "removed", lines: ["a"] },
    ]);
    const after = formatFrames([
      { label: "same", lines: ["a"] },
      { label: "changed", lines: ["b"] },
      { label: "added", lines: ["a"] },
    ]);
    const diff = diffFrameText(before, after);
    expect(diff).toEqual({ changed: ["changed"], added: ["added"], removed: ["removed"] });
    expect(formatFrameDiff(diff)).toContain("1 changed: changed");
  });

  it("reports a clean diff", () => {
    expect(formatFrameDiff(diffFrameText("", ""))).toBe("preview frames match.");
  });

  it("trims trailing whitespace only", () => {
    expect(stripAnsi("\u001b[31m x \u001b[39m  ")).toBe(" x");
  });
  it("crops blank rows from terminal-height renders", () => {
    expect(isBlankLine("\u001b[31m   \u001b[39m")).toBe(true);
    expect(cropBlankLines(["one", "   ", "two", "", "", "tail", "   ", ""])).toEqual([
      "one",
      "",
      "two",
      "",
      "tail",
    ]);
    expect(cropBlankLines(["", "", ""])).toEqual([]);
  });
});
