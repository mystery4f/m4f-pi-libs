import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { afterEach, describe, expect, it } from "vitest";
import { renderShots } from "../src/render.js";
import type { BrowserLike } from "../src/screenshot.js";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function tinyPng(): Buffer {
  const png = new PNG({ width: 2, height: 3 });
  png.data.fill(255);
  return PNG.sync.write(png);
}

function fakeBrowser(): BrowserLike {
  return {
    newContext: async () => ({
      newPage: async () => ({
        goto: async () => undefined,
        evaluate: async <T>(_pageFunction: () => T | Promise<T>): Promise<T> => undefined as T,
        $: async () => ({
          screenshot: async (options?: { path?: string }) => {
            const buffer = tinyPng();
            if (options?.path !== undefined) writeFileSync(options.path, buffer);
            return buffer;
          },
        }),
      }),
      close: async () => undefined,
    }),
    close: async () => undefined,
  };
}

describe("renderShots", () => {
  it("writes one HTML page and one measured PNG per shot", async () => {
    const directory = mkdtempSync(join(tmpdir(), "pi-preview-test-"));
    directories.push(directory);
    const rendered = await renderShots(
      [
        { label: "Sample List", out: "list.png", title: "list", lines: ["a"] },
        { label: "detail", out: "nested/detail.png", title: "detail", lines: ["b"] },
      ],
      { htmlDir: join(directory, "html"), outDir: join(directory, "png"), browser: fakeBrowser() },
    );
    expect(rendered).toHaveLength(2);
    expect(rendered[0]?.label).toBe("Sample List");
    expect(rendered[0]?.outPath.endsWith("list.png")).toBe(true);
    expect(rendered[1]?.outPath.endsWith("detail.png")).toBe(true);
    expect(readFileSync(rendered[0]?.htmlPath ?? "").toString()).toContain("<title>list</title>");
    expect(readFileSync(rendered[0]?.outPath ?? "").length).toBeGreaterThan(0);
    expect(rendered[0]?.width).toBe(2);
    expect(rendered[0]?.height).toBe(3);
  });
});
