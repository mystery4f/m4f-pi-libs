#!/usr/bin/env node
/**
 * `pi-preview render` — write the built-in sample frame set (or a JSON
 * `RenderShot[]` manifest) to PNG with a local Chrome or Edge.
 */

import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type RenderShot, renderShots } from "./render.js";
import { SAMPLE_SHOTS } from "./sample.js";

export interface CliOptions {
  outDir: string;
  htmlDir?: string;
  scale: number;
  browser?: string;
  frames?: string;
  help: boolean;
}

const USAGE = `Usage: pi-preview render [options]

Options:
  --out <dir>       PNG output directory (default: .tmp/pi-preview)
  --html-dir <dir>  HTML scratch directory (default: <out>/html)
  --scale <number>  Device scale factor (default: 1)
  --browser <path>  Chrome/Edge executable (default: PI_PREVIEW_BROWSER or auto-detect)
  --frames <json>   RenderShot[] manifest; default: built-in sample frames
  --help, -h        Show this help`;

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = { outDir: ".tmp/pi-preview", scale: 1, help: false };
  const args = argv[0] === "render" ? argv.slice(1) : argv;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const value = args[index + 1];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else if (
      arg === "--out" ||
      arg === "--html-dir" ||
      arg === "--browser" ||
      arg === "--frames"
    ) {
      if (value === undefined) throw new Error(`${arg} needs a value`);
      if (arg === "--out") options.outDir = value;
      else if (arg === "--html-dir") options.htmlDir = value;
      else if (arg === "--browser") options.browser = value;
      else options.frames = value;
      index += 1;
    } else if (arg === "--scale") {
      if (value === undefined) throw new Error("--scale needs a number");
      const scale = Number(value);
      if (!Number.isFinite(scale) || scale <= 0) throw new Error(`invalid --scale: ${value}`);
      options.scale = scale;
      index += 1;
    } else if (arg?.startsWith("-")) {
      throw new Error(`unknown option: ${arg}`);
    } else if (arg !== "render" && arg !== undefined) {
      throw new Error(`unknown command: ${arg}`);
    }
  }
  return options;
}

function readFrames(path: string): RenderShot[] {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!Array.isArray(parsed)) throw new Error(`${path}: expected a RenderShot[] array`);
  for (const [index, shot] of parsed.entries()) {
    if (typeof shot !== "object" || shot === null)
      throw new Error(`${path}[${String(index)}]: not an object`);
    const record = shot as Record<string, unknown>;
    if (
      !Array.isArray(record.lines) ||
      typeof record.title !== "string" ||
      typeof record.out !== "string"
    ) {
      throw new Error(`${path}[${String(index)}]: needs lines[], title and out`);
    }
  }
  return parsed as RenderShot[];
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const options = parseArgs(argv);
  if (options.help) {
    console.log(USAGE);
    return;
  }
  if (options.browser !== undefined) process.env.PI_PREVIEW_BROWSER = options.browser;
  const shots = options.frames === undefined ? SAMPLE_SHOTS : readFrames(options.frames);
  const htmlDir = options.htmlDir ?? join(options.outDir, "html");
  const rendered = await renderShots(shots, {
    htmlDir,
    outDir: options.outDir,
    scale: options.scale,
  });
  for (const shot of rendered) {
    console.log(`${shot.outPath}  ${String(shot.width)}x${String(shot.height)}`);
  }
}

const entry = process.argv[1];
const isMain = (): boolean => {
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) {
  await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
