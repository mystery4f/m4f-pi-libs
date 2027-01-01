# @mystery4f/pi-preview

Pi-style terminal previews: ANSI terminal pages, measured Chromium screenshots, deterministic text frame snapshots, GIF assembly and artifact validation.

## What it does

- `terminalPage(options)` turns coloured terminal lines plus a caption, spotlight target, demo badge, key hint and optional composer into a standalone HTML page shaped like a Pi terminal window.
- `renderShots(shots, options)` writes one HTML page per shot and photographs its measured bounds to PNG with a locally installed Chrome or Edge.
- `composeFrame` and `writeGif` put measured frames on one canvas, quantize to 256 colours and pace the loop; `readGif` reads frame count, canvas, per-frame delays and bytes back without a browser.
- `cropBlankLines` trims the blank tail a terminal-height render leaves behind, so a screenshot follows its content instead of a fixed viewport.
- `buildGifManifest` and `validateGif` enforce byte and one-loop duration limits; `validateGif` also compares frame pacing against a manifest.
- `formatFrames`, `parseFrameText`, `diffFrameText` and `formatFrameDiff` provide the deterministic text half of a preview gate: no browser, no pixels.
- `ssim` and `comparePngFiles` provide the perceptual half; `bytesIdentical` is the exact half, kept separate on purpose.
- `makeTheme` and `assertWidths` provide the 24-bit ANSI theme the Pi panel itself paints with.

The package never downloads a browser. `playwright-core` is an optional peer; install it yourself (or pass a Chromium launcher to `launchBrowser`) and point `PI_PREVIEW_BROWSER` at a local Chrome/Edge when the default paths do not match.

## CLI

```sh
npm install -D @mystery4f/pi-preview playwright-core
npx pi-preview render --out .tmp/pi-preview
npx pi-preview gif --frames-dir .tmp/frames --out docs/preview.gif
npx pi-preview check --gif docs/preview.gif --max-bytes 1048576
npx pi-preview compare --actual docs/preview.png --baseline docs/preview-baseline/preview.png
```

The `render` command draws a small built-in sample frame set with Pi chrome, a title bar, caption, spotlight and key hint. Pass `--scale 2` for retina output, `--browser /path/to/chrome` to choose the browser, or `--frames <json>` to render your own `RenderShot[]` manifest. `gif` sorts `*.png` in `--frames-dir` by name; `check` prints a frame manifest and exits non-zero on a limit miss; `compare` prints both the byte verdict and the SSIM score.

## Fonts, bytes and perception

`terminalPage` accepts a `fonts` object with `mono`, `sans` and `faceCss`. Without it the page uses the same Cascadia / JetBrains / DejaVu stack as Pi's own previews.

Exact byte identity is only promised on one pinned browser plus one pinned font stack: antialiasing and fallback fonts move pixels across operating systems. The text snapshots are deterministic everywhere. When the renderer or font changes, use `ssim` / `comparePngFiles` with the `0.99` default threshold; when the bytes must match, use `bytesIdentical` / `comparePngFiles`'s byte verdict. A CI gate normally runs the byte check on the pinned image and SSIM only when a renderer or font update is intended.

## API sketch

```ts
import {
  composeFrame,
  formatFrames,
  renderShots,
  terminalPage,
  validateGif,
  writeGif,
} from "@mystery4f/pi-preview";

const html = terminalPage({
  title: "~/work/storefront",
  lines: ["\u001b[35mPi\u001b[39m  ready"],
  step: "01",
  action: "open tasks",
  result: "5 running",
  badge: "Shift+↓",
  spotlight: true,
});

await renderShots(
  [{ label: "sample", out: "sample.png", title: "~/work/storefront", lines: ["ready"] }],
  { htmlDir: ".tmp/html", outDir: ".tmp/png" },
);

const gif = writeGif({ frames: [{ data: composeFrame(frame, { width: 680, height: 360, padding: 16 })] } });
const problems = validateGif(gif, { limits: { maxBytes: 1_048_576, maxLoopMs: 36_000 } });
```

## Compatibility

`0.1.x` releases stay compatible with the exported API and CLI documented here; breaking API changes move to `0.2.0`. Requires Node >= 22.19.
