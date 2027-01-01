# @mystery4f/pi-preview

Pi-style terminal previews: ANSI terminal pages, measured Chromium screenshots and deterministic text frame snapshots.

## What it does

- `terminalPage(options)` turns coloured terminal lines plus a caption, spotlight target, demo badge, key hint and optional composer into a standalone HTML page shaped like a Pi terminal window.
- `renderShots(shots, options)` writes one HTML page per shot and photographs its measured bounds to PNG with a locally installed Chrome or Edge.
- `formatFrames`, `parseFrameText`, `diffFrameText` and `formatFrameDiff` provide the deterministic text half of a preview gate: no browser, no pixels.
- `makeTheme` and `assertWidths` provide the 24-bit ANSI theme the Pi panel itself paints with.

The package never downloads a browser. `playwright-core` is an optional peer; install it yourself (or pass a Chromium launcher to `launchBrowser`) and point `PI_PREVIEW_BROWSER` at a local Chrome/Edge when the default paths do not match.

## CLI

```sh
npm install -D @mystery4f/pi-preview playwright-core
npx pi-preview render --out .tmp/pi-preview
```

The CLI renders a small built-in sample frame set with Pi chrome, a title bar, caption, spotlight and key hint. Pass `--scale 2` for retina output, `--browser /path/to/chrome` to choose the browser, or `--frames <json>` to render your own `RenderShot[]` manifest.

## Fonts and rendering limits

`terminalPage` accepts a `fonts` object with `mono`, `sans` and `faceCss`. Without it the page uses the same Cascadia / JetBrains / DejaVu stack as Pi's own previews. Chromium on different operating systems resolves fallback fonts differently, so PNG pixels are not promised to be byte-identical across machines; only `formatFrames` text snapshots are deterministic everywhere. For pixel checks, pin the browser and install the same font on every machine.

## API sketch

```ts
import { renderShots, terminalPage, formatFrames } from "@mystery4f/pi-preview";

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
```
