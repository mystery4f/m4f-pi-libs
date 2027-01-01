import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { prepareBundle } from "../src/index.js";

const roots: string[] = [];

function fixturePlugin(): string {
  const root = mkdtempSync(join(tmpdir(), "pi-boot-test-"));
  roots.push(root);
  writeFileSync(join(root, "package.json"), '{"name":"fixture","type":"module"}\n');
  return root;
}

function writeSource(root: string, source: string): void {
  mkdirSync(join(root, "src"), { recursive: true });
  writeFileSync(join(root, "src", "index.ts"), source);
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("prepareBundle", () => {
  it("reuses an unchanged bundle and reports rebuilt", async () => {
    const root = fixturePlugin();
    writeSource(root, "export const answer = 42;\n");

    const first = await prepareBundle({ root });
    const second = await prepareBundle({ root });

    expect(first.rebuilt).toBe(true);
    expect(second.rebuilt).toBe(false);
    expect(second.bundleUrl).toBe(first.bundleUrl);
  });

  it("rebuilds when the source changes and returns a new module", async () => {
    const root = fixturePlugin();
    writeSource(root, "export const answer = 42;\n");

    const first = await prepareBundle({ root });
    writeSource(root, "export const answer = 43;\n");
    const second = await prepareBundle({ root });

    expect(second.rebuilt).toBe(true);
    expect(second.bundleUrl).not.toBe(first.bundleUrl);
    const mod = (await import(second.bundleUrl)) as { answer: number };
    expect(mod.answer).toBe(43);
  });

  it("preserves import.meta.url for source files", async () => {
    const root = fixturePlugin();
    writeSource(root, "export const sourceUrl = import.meta.url;\n");

    const bundle = await prepareBundle({ root });
    const mod = (await import(bundle.bundleUrl)) as { sourceUrl: string };
    expect(mod.sourceUrl).toBe(pathToFileURL(join(root, "src", "index.ts")).href);
  });

  it("keeps only the requested number of bundles", async () => {
    const root = fixturePlugin();
    writeSource(root, "export const version = 1;\n");
    await prepareBundle({ root, keep: 2 });
    writeSource(root, "export const version = 2;\n");
    await prepareBundle({ root, keep: 2 });
    writeSource(root, "export const version = 3;\n");
    const last = await prepareBundle({ root, keep: 2 });

    const bundles = readdirSync(join(root, "dist")).filter((name) => name.startsWith("pi-bundle."));
    expect(bundles).toHaveLength(2);
    expect(bundles).toContain(last.bundleUrl.split("/").at(-1));
  });

  it("survives concurrent preparation with atomic output", async () => {
    const root = fixturePlugin();
    writeSource(root, "export const value = 'concurrent';\n");

    const results = await Promise.all(Array.from({ length: 4 }, () => prepareBundle({ root })));
    const urls = new Set(results.map((result) => result.bundleUrl));
    expect(urls.size).toBe(1);
    for (const result of results) expect(result.bundleUrl).toContain("pi-bundle.");
  });
});
