/**
 * Perceptual image comparison for preview baselines: global luminance SSIM.
 * This is deliberately separate from `bytesIdentical` in `validation.ts`.
 *
 * Bytes can only be compared on one pinned browser + font stack. SSIM is the
 * fallback when the renderer or font changes: it catches caption size and
 * spotlight contrast regressions without demanding byte-identical antialiasing.
 */

import { readFileSync } from "node:fs";
import { PNG } from "pngjs";

export interface PngImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export const DEFAULT_SSIM_THRESHOLD = 0.99;

/** Read a PNG from a path or from already-loaded bytes. */
export function readPng(source: string | Uint8Array): PngImage {
  const png = PNG.sync.read(
    typeof source === "string" ? readFileSync(source) : Buffer.from(source),
  );
  return { width: png.width, height: png.height, data: png.data };
}

function toGray(png: PngImage): Float64Array {
  const gray = new Float64Array(png.width * png.height);
  for (let index = 0; index < gray.length; index += 1) {
    const offset = index * 4;
    gray[index] =
      0.2126 * (png.data[offset] ?? 0) +
      0.7152 * (png.data[offset + 1] ?? 0) +
      0.0722 * (png.data[offset + 2] ?? 0);
  }
  return gray;
}

/** Global SSIM over luminance, with a uniform window over the whole image. */
export function ssim(a: PngImage, b: PngImage): number {
  if (a.width !== b.width || a.height !== b.height) return 0;
  const av = toGray(a);
  const bv = toGray(b);
  const n = av.length;
  let sumA = 0;
  let sumB = 0;
  for (let index = 0; index < n; index += 1) {
    sumA += av[index] ?? 0;
    sumB += bv[index] ?? 0;
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let varA = 0;
  let varB = 0;
  let cov = 0;
  for (let index = 0; index < n; index += 1) {
    const da = (av[index] ?? 0) - meanA;
    const db = (bv[index] ?? 0) - meanB;
    varA += da * da;
    varB += db * db;
    cov += da * db;
  }
  varA /= n;
  varB /= n;
  cov /= n;
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  return (
    ((2 * meanA * meanB + c1) * (2 * cov + c2)) /
    ((meanA ** 2 + meanB ** 2 + c1) * (varA + varB + c2))
  );
}

export interface VisualComparison {
  bytesIdentical: boolean;
  ssim: number;
  threshold: number;
  ok: boolean;
}

/** Compare two PNG files on both axes, reporting them separately. */
export function comparePngFiles(
  actualPath: string,
  baselinePath: string,
  threshold = DEFAULT_SSIM_THRESHOLD,
): VisualComparison {
  const actualBytes = readFileSync(actualPath);
  const baselineBytes = readFileSync(baselinePath);
  const sameBytes =
    actualBytes.length === baselineBytes.length &&
    actualBytes.every((byte, index) => byte === baselineBytes[index]);
  const score = ssim(readPng(actualBytes), readPng(baselineBytes));
  return { bytesIdentical: sameBytes, ssim: score, threshold, ok: score >= threshold };
}
