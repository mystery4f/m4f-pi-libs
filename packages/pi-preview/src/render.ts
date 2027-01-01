/**
 * The reusable render stage: one terminal page per shot, then one measured
 * screenshot per page. Hosts keep their scene manifest, fixtures and panel
 * code; this module only knows about lines and PNG files.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { type TerminalPageOptions, terminalPage } from "./page.js";
import {
  type BrowserLike,
  type ChromiumLauncher,
  launchBrowser,
  type Screenshot,
  screenshot,
} from "./screenshot.js";

export interface RenderShot extends TerminalPageOptions {
  /** Stable label used for the HTML filename and in the result. */
  label?: string;
  /** PNG path, relative to RenderShotsOptions.outDir unless absolute. */
  out: string;
}

export interface RenderShotsOptions {
  htmlDir: string;
  outDir?: string;
  scale?: number;
  selector?: string;
  browser?: BrowserLike;
  chromium?: ChromiumLauncher;
}

export interface RenderedShot extends Screenshot {
  label: string;
  htmlPath: string;
  outPath: string;
}

const slug = (value: string, fallback: string): string => {
  const clean = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean === "" ? fallback : clean;
};

/** Render a list of shots in order, reusing one browser for the whole batch. */
export async function renderShots(
  shots: readonly RenderShot[],
  options: RenderShotsOptions,
): Promise<RenderedShot[]> {
  mkdirSync(options.htmlDir, { recursive: true });
  const ownBrowser = options.browser === undefined;
  const browser = options.browser ?? (await launchBrowser(options.chromium));
  const results: RenderedShot[] = [];
  try {
    for (const [index, shot] of shots.entries()) {
      const label = shot.label ?? `shot-${String(index + 1)}`;
      const htmlPath = join(options.htmlDir, `${slug(label, `shot-${String(index + 1)}`)}.html`);
      writeFileSync(htmlPath, terminalPage(shot));
      const outPath = resolve(options.outDir ?? ".", shot.out);
      mkdirSync(dirname(outPath), { recursive: true });
      const rendered = await screenshot(browser, {
        htmlPath,
        outPath,
        scale: options.scale,
        selector: options.selector,
      });
      results.push({ label, htmlPath, outPath, ...rendered });
    }
  } finally {
    if (ownBrowser) await browser.close();
  }
  return results;
}
