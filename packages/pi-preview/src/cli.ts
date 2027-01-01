#!/usr/bin/env node
/**
 * `pi-preview` CLI — render sample frames, assemble GIFs, check GIF limits,
 * and compare a PNG baseline on both exact bytes and perceptual SSIM.
 */

import { readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readGif, writeGif } from "./gif.js";
import { type RenderShot, renderShots } from "./render.js";
import { SAMPLE_SHOTS } from "./sample.js";
import { buildGifManifest, DEFAULT_GIF_LIMITS, validateGif } from "./validation.js";
import { comparePngFiles, DEFAULT_SSIM_THRESHOLD } from "./visual.js";

export type CliCommand = "render" | "gif" | "check" | "compare" | "help";

export interface CliOptions {
  command: CliCommand;
  outDir?: string;
  htmlDir?: string;
  scale?: number;
  browser?: string;
  frames?: string;
  framesDir?: string;
  out?: string;
  delay?: number;
  lastDelay?: number;
  gif?: string;
  maxBytes?: number;
  maxLoopMs?: number;
  actual?: string;
  baseline?: string;
  threshold?: number;
  requireBytes?: boolean;
  help: boolean;
}

const USAGE = `Usage: pi-preview <command> [options]

Commands:
  render                        Render built-in sample frames (or a JSON RenderShot[])
    --out <dir>                 PNG output directory (default: .tmp/pi-preview)
    --html-dir <dir>            HTML scratch directory (default: <out>/html)
    --scale <number>            Device scale factor (default: 1)
    --browser <path>            Chrome/Edge executable (default: PI_PREVIEW_BROWSER)
    --frames <json>             RenderShot[] manifest

  gif                           Assemble a GIF from a directory of PNG frames
    --frames-dir <dir>          Directory of *.png frames, sorted by name
    --out <file>                Output GIF path
    --delay <ms>                Per-frame delay (default: 1100)
    --last-delay <ms>           Last-frame delay (default: 2600)

  check                         Read a GIF and validate byte/duration limits
    --gif <file>                GIF to read
    --max-bytes <number>        Byte limit (default: 1048576)
    --max-loop-ms <number>      One-loop duration limit (default: 36000)

  compare                       Compare actual vs baseline PNG
    --actual <file>             Current PNG
    --baseline <file>           Baseline PNG
    --threshold <number>        SSIM threshold (default: 0.99)
    --require-bytes             Also fail when the bytes differ (default: false)

  --help, -h                    Show this help`;

function numberValue(arg: string, value: string | undefined): number {
  if (value === undefined) throw new Error(`${arg} needs a number`);
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`invalid ${arg}: ${value}`);
  return number;
}

export function parseArgs(argv: readonly string[]): CliOptions {
  const args = [...argv];
  if (args.length === 0 || args.includes("--help") || args.includes("-h") || args[0] === "help") {
    return { command: "help", help: true };
  }
  const first = args[0];
  const command = (first !== undefined && !first.startsWith("-") ? first : "render") as CliCommand;
  if (!["render", "gif", "check", "compare"].includes(command)) {
    throw new Error(`unknown command: ${String(first)}`);
  }
  if (first !== undefined && !first.startsWith("-")) args.shift();
  const options: CliOptions = {
    command,
    help: false,
    ...(command === "render"
      ? { outDir: ".tmp/pi-preview", scale: 1 }
      : command === "compare"
        ? { threshold: DEFAULT_SSIM_THRESHOLD }
        : {}),
  };
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const value = args[index + 1];
    if (arg === "--out") {
      if (value === undefined) throw new Error("--out needs a value");
      if (command === "gif") options.out = value;
      else options.outDir = value;
      index += 1;
    } else if (arg === "--html-dir") {
      if (value === undefined) throw new Error("--html-dir needs a value");
      options.htmlDir = value;
      index += 1;
    } else if (arg === "--scale") {
      options.scale = numberValue("--scale", value);
      index += 1;
    } else if (arg === "--browser") {
      if (value === undefined) throw new Error("--browser needs a value");
      options.browser = value;
      index += 1;
    } else if (arg === "--frames") {
      if (value === undefined) throw new Error("--frames needs a value");
      options.frames = value;
      index += 1;
    } else if (arg === "--frames-dir") {
      if (value === undefined) throw new Error("--frames-dir needs a value");
      options.framesDir = value;
      index += 1;
    } else if (arg === "--delay") {
      options.delay = numberValue("--delay", value);
      index += 1;
    } else if (arg === "--last-delay") {
      options.lastDelay = numberValue("--last-delay", value);
      index += 1;
    } else if (arg === "--gif") {
      if (value === undefined) throw new Error("--gif needs a value");
      options.gif = value;
      index += 1;
    } else if (arg === "--max-bytes") {
      options.maxBytes = numberValue("--max-bytes", value);
      index += 1;
    } else if (arg === "--max-loop-ms") {
      options.maxLoopMs = numberValue("--max-loop-ms", value);
      index += 1;
    } else if (arg === "--actual") {
      if (value === undefined) throw new Error("--actual needs a value");
      options.actual = value;
      index += 1;
    } else if (arg === "--baseline") {
      if (value === undefined) throw new Error("--baseline needs a value");
      options.baseline = value;
      index += 1;
    } else if (arg === "--threshold") {
      options.threshold = numberValue("--threshold", value);
      index += 1;
    } else if (arg === "--require-bytes") {
      options.requireBytes = true;
    } else if (arg?.startsWith("-")) {
      throw new Error(`unknown option: ${arg}`);
    } else if (arg !== undefined) {
      throw new Error(`unexpected argument: ${arg}`);
    }
  }
  if (command === "gif" && (options.framesDir === undefined || options.out === undefined)) {
    throw new Error("gif needs --frames-dir and --out");
  }
  if (command === "check" && options.gif === undefined) throw new Error("check needs --gif");
  if (command === "compare" && (options.actual === undefined || options.baseline === undefined)) {
    throw new Error("compare needs --actual and --baseline");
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
  if (options.command === "help") {
    console.log(USAGE);
    return;
  }
  if (options.command === "render") {
    if (options.browser !== undefined) process.env.PI_PREVIEW_BROWSER = options.browser;
    const shots = options.frames === undefined ? SAMPLE_SHOTS : readFrames(options.frames);
    const outDir = options.outDir ?? ".tmp/pi-preview";
    const htmlDir = options.htmlDir ?? join(outDir, "html");
    const rendered = await renderShots(shots, { htmlDir, outDir, scale: options.scale });
    for (const shot of rendered) {
      console.log(`${shot.outPath}  ${String(shot.width)}x${String(shot.height)}`);
    }
    return;
  }
  if (options.command === "gif") {
    const framesDir = options.framesDir ?? "";
    const files = readdirSync(framesDir)
      .filter((file) => file.toLowerCase().endsWith(".png"))
      .sort()
      .map((file) => ({ label: file, data: readFileSync(join(framesDir, file)) }));
    if (files.length === 0) throw new Error(`${framesDir}: no PNG frames`);
    const gif = writeGif({ frames: files, delay: options.delay, lastDelay: options.lastDelay });
    const out = options.out ?? "preview.gif";
    writeFileSync(out, gif);
    const info = readGif(gif);
    console.log(
      `${out}  ${String(info.width)}x${String(info.height)}  ${String(files.length)} frames  ${String(gif.length)} bytes`,
    );
    return;
  }
  if (options.command === "check") {
    const gif = readGif(options.gif ?? "");
    const limits = {
      ...DEFAULT_GIF_LIMITS,
      ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
      ...(options.maxLoopMs === undefined ? {} : { maxLoopMs: options.maxLoopMs }),
    };
    const problems = validateGif(gif, { limits });
    console.log(JSON.stringify(buildGifManifest(gif), null, 2));
    if (problems.length > 0) {
      for (const problem of problems) console.error(`  - ${problem}`);
      process.exitCode = 1;
      return;
    }
    console.log("gif limits ok");
    return;
  }
  const comparison = comparePngFiles(
    options.actual ?? "",
    options.baseline ?? "",
    options.threshold ?? DEFAULT_SSIM_THRESHOLD,
  );
  console.log(`bytes identical: ${comparison.bytesIdentical ? "yes" : "no"}`);
  console.log(
    `ssim ${comparison.ssim.toFixed(4)} (threshold ${String(comparison.threshold)}) ${comparison.ok ? "ok" : "FAIL"}`,
  );
  if (!comparison.ok || (options.requireBytes === true && !comparison.bytesIdentical)) {
    process.exitCode = 1;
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
