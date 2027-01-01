declare module "gifenc" {
  export interface GifEncoder {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options?: { palette?: number[][]; delay?: number; repeat?: number },
    ): void;
    finish(): void;
    bytes(): Uint8Array;
  }

  export function GIFEncoder(): GifEncoder;
  export function applyPalette(data: Uint8Array, palette: number[][]): Uint8Array;
  export function quantize(data: Uint8Array, maxColors: number, options?: unknown): number[][];
}
