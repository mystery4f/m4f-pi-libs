import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { type readPng, ssim } from "../src/visual.js";

function pngData(color: [number, number, number]): PngImage {
  const image = new PNG({ width: 2, height: 2 });
  for (let index = 0; index < 4; index += 1) {
    const offset = index * 4;
    image.data[offset] = color[0];
    image.data[offset + 1] = color[1];
    image.data[offset + 2] = color[2];
    image.data[offset + 3] = 255;
  }
  return { width: 2, height: 2, data: image.data };
}

type PngImage = ReturnType<typeof readPng>;

describe("visual", () => {
  it("scores identical images at one", () => {
    expect(ssim(pngData([20, 30, 40]), pngData([20, 30, 40]))).toBeCloseTo(1, 6);
  });

  it("scores a changed pixel below one", () => {
    const changed = pngData([20, 30, 40]);
    changed.data[0] = 240;
    expect(ssim(pngData([20, 30, 40]), changed)).toBeLessThan(0.99);
  });

  it("returns zero for different dimensions", () => {
    expect(ssim(pngData([1, 2, 3]), { width: 3, height: 2, data: new Uint8Array(24) })).toBe(0);
  });
});
