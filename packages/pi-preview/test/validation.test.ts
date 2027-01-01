import { describe, expect, it } from "vitest";
import {
  buildGifManifest,
  bytesIdentical,
  DEFAULT_GIF_LIMITS,
  type GifLimits,
  type GifSpec,
  validateGif,
} from "../src/validation.js";

const limits: GifLimits = { ...DEFAULT_GIF_LIMITS, targetLoopMs: 5_000, minLoopMs: 100 };
const spec: GifSpec = {
  frames: [
    { label: "one", ms: 100 },
    { label: "two", ms: 200 },
  ],
  targetLoopMs: 5_000,
  minLoopMs: 100,
};
const gif = {
  width: 10,
  height: 10,
  bytes: 1_000,
  frames: [
    { delay: 100, bytes: 10 },
    { delay: 200, bytes: 20 },
  ],
};

describe("validation", () => {
  it("builds a labelled frame manifest", () => {
    expect(buildGifManifest(gif, spec)).toEqual({
      width: 10,
      height: 10,
      bytes: 1_000,
      loopMs: 300,
      frames: [
        { label: "one", delay: 100, bytes: 10 },
        { label: "two", delay: 200, bytes: 20 },
      ],
    });
  });

  it("passes a gif inside its limits", () => {
    expect(validateGif(gif, { limits, spec, expectedWidth: 10, expectedHeight: 10 })).toEqual([]);
  });

  it("reports byte, duration and frame pacing problems", () => {
    const problems = validateGif(
      {
        ...gif,
        bytes: 2_000_000,
        frames: [
          { delay: 40, bytes: 1 },
          { delay: 9_000, bytes: 2 },
        ],
      },
      { limits: { ...limits, maxLoopMs: 1_000 } },
    );
    expect(problems.some((problem) => problem.includes("over the 1048576 byte limit"))).toBe(true);
    expect(problems.some((problem) => problem.includes("over the 1000 ms limit"))).toBe(true);
  });

  it("compares exact bytes", () => {
    expect(bytesIdentical(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(bytesIdentical(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(bytesIdentical(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });
});
