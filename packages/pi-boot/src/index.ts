/**
 * Atomic, content-addressed bundle preparation for Pi plugin boot entries.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const BUNDLE_PATTERN = /^pi-bundle\.[a-f0-9]{32}\.js$/;
const TEMP_PATTERN = /^\.pi-bundle\..+\.tmp$/;
const DEFAULT_KEEP = 3;
const STALE_TEMP_MS = 60 * 60 * 1000;

export interface PrepareBundleOptions {
  /** Absolute path to the plugin root containing the source tree. */
  readonly root: string;
  /** Source directory relative to root. Defaults to "src". */
  readonly sourceDir?: string;
  /** Entry file relative to root. Defaults to "src/index.ts". */
  readonly entry?: string;
  /** Bundle output directory relative to root. Defaults to "dist". */
  readonly outDir?: string;
  /** esbuild target. Defaults to "node22". */
  readonly target?: string;
  /** Number of recent bundles kept during cleanup. Defaults to 3. */
  readonly keep?: number;
}

export interface PreparedBundle {
  readonly bundleUrl: string;
  readonly rebuilt: boolean;
}

interface BundleFile {
  readonly path: string;
  readonly mtime: number;
}

function collectSourceFiles(dir: string, base: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectSourceFiles(full, base));
    else if (entry.name.endsWith(".ts")) files.push(relative(base, full).split(sep).join("/"));
  }
  return files.sort();
}

function sourceHash(
  sourceDir: string,
  options: Required<Pick<PrepareBundleOptions, "entry" | "target">>,
): string {
  const files = collectSourceFiles(sourceDir, sourceDir);
  if (files.length === 0)
    throw new Error(`@mystery4f/pi-boot: no TypeScript sources under ${sourceDir}`);
  const hash = createHash("sha256");
  hash.update("pi-boot-v1\0");
  hash.update(options.entry);
  hash.update("\0");
  hash.update(options.target);
  hash.update("\0");
  for (const file of files) {
    hash.update(file);
    hash.update("\0");
    hash.update(readFileSync(join(sourceDir, file)));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 32);
}

function listBundles(outDir: string): BundleFile[] {
  try {
    return readdirSync(outDir)
      .filter((name) => BUNDLE_PATTERN.test(name))
      .map((name) => {
        const path = join(outDir, name);
        return { path, mtime: statSync(path).mtimeMs };
      });
  } catch {
    return [];
  }
}

function pruneBundles(outDir: string, current: string, keep: number): void {
  const others = listBundles(outDir)
    .filter((bundle) => bundle.path !== current)
    .sort((a, b) => b.mtime - a.mtime);
  const keepOthers = Math.max(0, keep - 1);
  for (const bundle of others.slice(keepOthers)) rmSync(bundle.path, { force: true });
}

function pruneStaleTemps(outDir: string): void {
  const now = Date.now();
  try {
    for (const name of readdirSync(outDir)) {
      if (!TEMP_PATTERN.test(name)) continue;
      const path = join(outDir, name);
      if (now - statSync(path).mtimeMs > STALE_TEMP_MS) rmSync(path, { force: true });
    }
  } catch {
    // A missing output directory means there is nothing to clean.
  }
}

export async function prepareBundle(options: PrepareBundleOptions): Promise<PreparedBundle> {
  const root = resolve(options.root);
  const sourceDir = join(root, options.sourceDir ?? "src");
  const entry = options.entry ?? "src/index.ts";
  const outDir = join(root, options.outDir ?? "dist");
  const target = options.target ?? "node22";
  const keep = options.keep ?? DEFAULT_KEEP;

  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error("@mystery4f/pi-boot: keep must be a positive integer");
  }
  if (!existsSync(join(root, entry))) {
    throw new Error(`@mystery4f/pi-boot: entry not found: ${join(root, entry)}`);
  }
  if (!existsSync(sourceDir)) {
    throw new Error(`@mystery4f/pi-boot: source directory not found: ${sourceDir}`);
  }

  mkdirSync(outDir, { recursive: true });
  pruneStaleTemps(outDir);

  const hash = sourceHash(sourceDir, { entry, target });
  const finalPath = join(outDir, `pi-bundle.${hash}.js`);
  const fresh = listBundles(outDir).find((bundle) => bundle.path === finalPath);
  if (fresh) {
    pruneBundles(outDir, finalPath, keep);
    return { bundleUrl: pathToFileURL(finalPath).href, rebuilt: false };
  }

  const tempPath = join(outDir, `.pi-bundle.${hash}.${process.pid}.${Date.now()}.tmp`);
  try {
    await build({
      absWorkingDir: root,
      entryPoints: [join(root, entry)],
      outfile: tempPath,
      bundle: true,
      format: "esm",
      platform: "node",
      target,
      packages: "external",
      logLevel: "warning",
      plugins: [
        {
          name: "keep-source-url",
          setup(esbuild) {
            esbuild.onLoad({ filter: /[\\/]src[\\/].*\.ts$/ }, (args) => {
              const source = readFileSync(args.path, "utf8");
              if (!source.includes("import.meta.url")) {
                return { contents: source, loader: "ts" };
              }
              const rel = relative(outDir, args.path).split(sep).join("/");
              const url = `new URL(${JSON.stringify(rel)}, import.meta.url).href`;
              return { contents: source.replaceAll("import.meta.url", url), loader: "ts" };
            });
          },
        },
      ],
    });
    if (existsSync(finalPath)) {
      rmSync(tempPath, { force: true });
      pruneBundles(outDir, finalPath, keep);
      return { bundleUrl: pathToFileURL(finalPath).href, rebuilt: false };
    }
    renameSync(tempPath, finalPath);
  } catch (error) {
    rmSync(tempPath, { force: true });
    throw error;
  }

  pruneBundles(outDir, finalPath, keep);
  return { bundleUrl: pathToFileURL(finalPath).href, rebuilt: true };
}
