import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { composeFrame, readGif, writeGif } from "../src/gif.js";

function png(width: number, height: number, color: [number, number, number]): Buffer {
  const image = new PNG({ width, height });
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    image.data[offset] = color[0];
    image.data[offset + 1] = color[1];
    image.data[offset + 2] = color[2];
    image.data[offset + 3] = 255;
  }
  return PNG.sync.write(image);
}

describe("gif", () => {
  it("composes a measured frame onto a padded canvas", () => {
    const pixel = PNG.sync.read(png(2, 2, [255, 0, 0]));
    const frame = { width: 2, height: 2, data: pixel.data };
    const composed = PNG.sync.read(composeFrame(frame, { width: 4, height: 4, padding: 1 }));
    expect([composed.width, composed.height]).toEqual([4, 4]);
    const corner = composed.data[0] ?? 0;
    const center = composed.data[(1 * 4 + 1) * 4] ?? 0;
    expect(corner).toBe(0x0b);
    expect(center).toBe(255);
  });

  it("writes paced frames and reads them back from the bytes", () => {
    const gif = writeGif({
      frames: [{ data: png(2, 2, [255, 0, 0]) }, { data: png(2, 2, [0, 255, 0]) }],
      delays: [100, 200],
    });
    const info = readGif(gif);
    expect([info.width, info.height]).toEqual([2, 2]);
    expect(info.frames.map((frame) => frame.delay)).toEqual([100, 200]);
    expect(info.bytes).toBe(gif.length);
  });

  it("is deterministic for identical input", () => {
    const frames = [{ data: png(2, 2, [1, 2, 3]) }, { data: png(2, 2, [4, 5, 6]) }];
    expect(writeGif({ frames }).equals(writeGif({ frames }))).toBe(true);
  });

  it("rejects frames whose canvas sizes disagree", () => {
    expect(() =>
      writeGif({
        frames: [{ data: png(2, 2, [1, 1, 1]) }, { data: png(3, 2, [2, 2, 2]) }],
      }),
    ).toThrow("expected 2x2");
  });
});
