/**
 * Validation for GIF artifacts: manifest generation, byte and duration limits,
 * and exact byte comparison.
 *
 * Exact bytes belong here. Perceptual tolerance lives in `visual.ts`; a font or
 * browser change is allowed to move pixels but not to skip this module's limits.
 */

import type { GifInfo } from "./gif.js";

export const DEFAULT_GIF_LIMITS: GifLimits = {
  maxBytes: 1024 * 1024,
  maxLoopMs: 36_000,
};

export interface GifLimits {
  maxBytes: number;
  maxLoopMs: number;
  minLoopMs?: number;
  targetLoopMs?: number;
}

export interface GifFrameSpec {
  label: string;
  ms: number;
}

export interface GifSpec {
  frames: readonly GifFrameSpec[];
  targetLoopMs?: number;
  minLoopMs?: number;
}

export interface GifManifestFrame {
  label: string;
  delay: number;
  bytes: number;
}

export interface GifManifest {
  width: number;
  height: number;
  bytes: number;
  loopMs: number;
  frames: GifManifestFrame[];
}

export interface GifValidationOptions {
  limits: GifLimits;
  spec?: GifSpec;
  expectedWidth?: number;
  expectedHeight?: number;
}

/** Build the compact manifest a release gate or a review can read at a glance. */
export function buildGifManifest(gif: GifInfo, spec?: GifSpec): GifManifest {
  return {
    width: gif.width,
    height: gif.height,
    bytes: gif.bytes,
    loopMs: gif.frames.reduce((sum, frame) => sum + frame.delay, 0),
    frames: gif.frames.map((frame, index) => ({
      label: spec?.frames[index]?.label ?? `frame-${String(index)}`,
      delay: frame.delay,
      bytes: frame.bytes,
    })),
  };
}

/** Every problem that makes a GIF miss its spec or limits; empty means valid. */
export function validateGif(gif: GifInfo, options: GifValidationOptions): string[] {
  const problems: string[] = [];
  const { limits, spec, expectedWidth, expectedHeight } = options;
  if (expectedWidth !== undefined && gif.width !== expectedWidth) {
    problems.push(`canvas width is ${String(gif.width)}, expected ${String(expectedWidth)}`);
  }
  if (expectedHeight !== undefined && gif.height !== expectedHeight) {
    problems.push(`canvas height is ${String(gif.height)}, expected ${String(expectedHeight)}`);
  }
  if (spec !== undefined && gif.frames.length !== spec.frames.length) {
    problems.push(
      `the gif plays ${String(gif.frames.length)} frames, manifest names ${String(spec.frames.length)}`,
    );
  }
  if (spec !== undefined) {
    for (const [index, step] of spec.frames.entries()) {
      const frame = gif.frames[index];
      if (frame !== undefined && frame.delay !== step.ms) {
        problems.push(
          `frame ${String(index)} (${step.label}) holds ${String(frame.delay)} ms, manifest says ${String(step.ms)}`,
        );
      }
    }
    const target = spec.targetLoopMs ?? limits.targetLoopMs;
    const minimum = spec.minLoopMs ?? limits.minLoopMs;
    const loopMs = gif.frames.reduce((sum, frame) => sum + frame.delay, 0);
    if (target !== undefined && loopMs > target) {
      problems.push(`one loop is ${String(loopMs)} ms, over the ${String(target)} ms target`);
    }
    if (minimum !== undefined && loopMs < minimum) {
      problems.push(`one loop is ${String(loopMs)} ms, under the ${String(minimum)} ms target`);
    }
  }
  const loopMs = gif.frames.reduce((sum, frame) => sum + frame.delay, 0);
  if (loopMs > limits.maxLoopMs) {
    problems.push(
      `one loop is ${String(loopMs)} ms, over the ${String(limits.maxLoopMs)} ms limit`,
    );
  }
  if (gif.bytes > limits.maxBytes) {
    problems.push(
      `the gif is ${String(gif.bytes)} bytes, over the ${String(limits.maxBytes)} byte limit`,
    );
  }
  return problems;
}

/** Exact bytes only: use `ssim` in `visual.ts` when renderer tolerance is allowed. */
export function bytesIdentical(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false;
  }
  return true;
}
