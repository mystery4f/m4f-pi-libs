/**
 * GIF assembly and byte-level reading: compose measured PNG frames onto one
 * flat canvas, quantize to 256 colours, pace the frames, and read the result
 * back without a browser.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { GifEncoder } from "gifenc";
import { PNG } from "pngjs";

const require = createRequire(import.meta.url);
const gifenc = require("gifenc") as {
  GIFEncoder(): GifEncoder;
  applyPalette(data: Uint8Array, palette: number[][]): Uint8Array;
  quantize(data: Uint8Array, maxColors: number, options?: unknown): number[][];
};

export interface FrameImage {
  label?: string;
  width: number;
  height: number;
  data: Uint8Array;
}

export interface ComposeFrameOptions {
  width: number;
  height: number;
  padding: number;
  background?: string;
}

/** Compose one measured frame onto a shared canvas with a flat backdrop. */
export function composeFrame(
  frame: FrameImage,
  { width, height, padding, background = "#0b0d12" }: ComposeFrameOptions,
): Buffer {
  const canvas = new PNG({ width, height });
  const hex = background.slice(1);
  const r = Number.parseInt(hex.slice(0, 2), 16);
  const g = Number.parseInt(hex.slice(2, 4), 16);
  const b = Number.parseInt(hex.slice(4, 6), 16);
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    canvas.data[offset] = r;
    canvas.data[offset + 1] = g;
    canvas.data[offset + 2] = b;
    canvas.data[offset + 3] = 255;
  }
  const x0 = Math.max(padding, Math.floor((width - frame.width) / 2));
  const y0 = padding;
  for (let y = 0; y < frame.height; y += 1) {
    const dy = y0 + y;
    if (dy < 0 || dy >= height) continue;
    for (let x = 0; x < frame.width; x += 1) {
      const dx = x0 + x;
      if (dx < 0 || dx >= width) continue;
      const src = (y * frame.width + x) * 4;
      const dst = (dy * width + dx) * 4;
      const alpha = (frame.data[src + 3] ?? 0) / 255;
      canvas.data[dst] = Math.round(
        (frame.data[src] ?? 0) * alpha + (canvas.data[dst] ?? 0) * (1 - alpha),
      );
      canvas.data[dst + 1] = Math.round(
        (frame.data[src + 1] ?? 0) * alpha + (canvas.data[dst + 1] ?? 0) * (1 - alpha),
      );
      canvas.data[dst + 2] = Math.round(
        (frame.data[src + 2] ?? 0) * alpha + (canvas.data[dst + 2] ?? 0) * (1 - alpha),
      );
      canvas.data[dst + 3] = 255;
    }
  }
  return PNG.sync.write(canvas);
}

export interface GifFrameInput {
  label?: string;
  data: Uint8Array;
}

export interface WriteGifOptions {
  frames: readonly GifFrameInput[];
  delay?: number;
  lastDelay?: number;
  delays?: readonly number[];
}

/**
 * Assemble PNG screenshots into one looping GIF. All frames must already share
 * the same canvas dimensions; `delays[index]` overrides the pacing for one frame.
 */
export function writeGif({
  frames,
  delay = 1_100,
  lastDelay = 2_600,
  delays,
}: WriteGifOptions): Buffer {
  const gif = gifenc.GIFEncoder();
  let expected: { width: number; height: number } | null = null;
  frames.forEach((frame, index) => {
    const png = PNG.sync.read(Buffer.from(frame.data));
    if (expected === null) expected = { width: png.width, height: png.height };
    if (png.width !== expected.width || png.height !== expected.height) {
      throw new Error(
        `gif frame ${String(index)} is ${String(png.width)}x${String(png.height)}, expected ${String(expected.width)}x${String(expected.height)}`,
      );
    }
    const palette = gifenc.quantize(png.data, 256);
    gif.writeFrame(gifenc.applyPalette(png.data, palette), png.width, png.height, {
      palette,
      delay: delays?.[index] ?? (index === frames.length - 1 ? lastDelay : delay),
      repeat: index === 0 ? 0 : undefined,
    });
  });
  gif.finish();
  return Buffer.from(gif.bytes());
}

export interface GifFrameInfo {
  delay: number;
  bytes: number;
}

export interface GifInfo {
  width: number;
  height: number;
  bytes: number;
  frames: GifFrameInfo[];
}

/** Frame count, canvas and the delay of each frame, straight out of the bytes. */
export function readGif(source: string | Uint8Array): GifInfo {
  const buf = typeof source === "string" ? readFileSync(source) : Buffer.from(source);
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  const packed = buf[10] ?? 0;
  let at = 13;
  if (packed & 0x80) at += 3 * 2 ** ((packed & 7) + 1);
  const frames: GifFrameInfo[] = [];
  let pendingDelay = 0;
  while (at < buf.length) {
    const marker = buf[at];
    if (marker === 0x21) {
      const label = buf[at + 1];
      const size = buf[at + 2] ?? 0;
      const start = at + 3;
      if (label === 0xf9) pendingDelay = buf.readUInt16LE(start + 1) * 10;
      let cursor = start + size;
      while (buf[cursor] !== 0) cursor += (buf[cursor] ?? 0) + 1;
      at = cursor + 1;
      continue;
    }
    if (marker === 0x2c) {
      const image = buf[at + 9] ?? 0;
      let cursor = at + 10;
      if (image & 0x80) cursor += 3 * 2 ** ((image & 7) + 1);
      let bytes = 0;
      let walk = cursor + 1;
      while (buf[walk] !== 0) {
        bytes += buf[walk] ?? 0;
        walk += (buf[walk] ?? 0) + 1;
      }
      frames.push({ delay: pendingDelay, bytes });
      at = walk + 1;
      pendingDelay = 0;
      continue;
    }
    if (marker === 0x3b) break;
    at += 1;
  }
  return { width, height, bytes: buf.length, frames };
}
