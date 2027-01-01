/**
 * Photographing pages: one headless Chromium (an installed Edge or Chrome,
 * never a downloaded bundle) and measured screenshots.
 *
 * `playwright-core` is an optional peer. If the caller already owns a browser
 * it can pass the launcher in, which keeps tests and other hosts free of the
 * dependency.
 */

import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PNG } from "pngjs";

export interface LaunchOptions {
  executablePath?: string;
  channel?: string;
  headless?: boolean;
}

export interface BrowserContextOptions {
  viewport: { width: number; height: number };
  deviceScaleFactor: number;
}

export interface ElementHandleLike {
  screenshot(options?: { path?: string }): Promise<Uint8Array>;
}

export interface PageLike {
  goto(
    url: string,
    options?: { waitUntil?: "load" | "domcontentloaded" | "networkidle" },
  ): Promise<unknown>;
  evaluate<T>(pageFunction: () => T | Promise<T>): Promise<T>;
  $(selector: string): Promise<ElementHandleLike | null>;
}

export interface BrowserContextLike {
  newPage(): Promise<PageLike>;
  close(): Promise<void>;
}

export interface BrowserLike {
  newContext(options: BrowserContextOptions): Promise<BrowserContextLike>;
  close(): Promise<void>;
}

export interface ChromiumLauncher {
  launch(options?: LaunchOptions): Promise<BrowserLike>;
}

export interface ScreenshotOptions {
  htmlPath: string;
  outPath?: string;
  scale?: number;
  selector?: string;
}

export interface Screenshot {
  width: number;
  height: number;
  data: Uint8Array;
  buffer: Buffer;
}

/** Browser executables the preview pipeline knows how to find, in order. */
export function findBrowserCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  return [
    env.PI_PREVIEW_BROWSER,
    env.PREVIEW_BROWSER,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge-stable",
  ].filter((candidate): candidate is string => candidate !== undefined && candidate !== "");
}

async function loadPlaywrightChromium(): Promise<ChromiumLauncher> {
  try {
    const module = (await import("playwright-core")) as { chromium?: ChromiumLauncher };
    if (module.chromium === undefined) throw new Error("module exports no chromium launcher");
    return module.chromium;
  } catch (error) {
    throw new Error(
      `playwright-core is not available (${error instanceof Error ? error.message : String(error)}); install it or pass a Chromium launcher to launchBrowser()`,
    );
  }
}

/** Launch the first browser that starts, so the script needs no install step. */
export async function launchBrowser(chromium?: ChromiumLauncher): Promise<BrowserLike> {
  const launcher = chromium ?? (await loadPlaywrightChromium());
  const problems: string[] = [];
  for (const candidate of findBrowserCandidates()) {
    if (!existsSync(candidate)) continue;
    try {
      return await launcher.launch({ executablePath: candidate });
    } catch (error) {
      problems.push(`${candidate}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const channel of ["msedge", "chrome"]) {
    try {
      return await launcher.launch({ channel });
    } catch (error) {
      problems.push(`${channel}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(
    `no Chromium to drive; install Chrome or Edge, or set PI_PREVIEW_BROWSER:\n  ${problems.join("\n  ")}`,
  );
}

/**
 * Screenshot one selector and return its measured PNG pixels. The selector is
 * `.stage` for stills and `.window` for GIF frames, so a frame's height follows
 * its real content instead of a precomputed chrome constant.
 */
export async function screenshot(
  browser: BrowserLike,
  { htmlPath, outPath, scale = 1, selector = ".stage" }: ScreenshotOptions,
): Promise<Screenshot> {
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1200 },
    deviceScaleFactor: scale,
  });
  try {
    const page = await context.newPage();
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const element = await page.$(selector);
    if (element === null) throw new Error(`no ${selector} in ${htmlPath}`);
    const buffer = Buffer.from(
      await element.screenshot(outPath === undefined ? {} : { path: outPath }),
    );
    const png = PNG.sync.read(buffer);
    return { width: png.width, height: png.height, data: png.data, buffer: buffer.subarray() };
  } finally {
    await context.close();
  }
}
