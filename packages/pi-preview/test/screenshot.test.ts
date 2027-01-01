import { describe, expect, it } from "vitest";
import { findBrowserCandidates, launchBrowser } from "../src/screenshot.js";

describe("screenshot", () => {
  it("puts explicit browser overrides first", () => {
    const candidates = findBrowserCandidates({
      PI_PREVIEW_BROWSER: "/opt/pi/chrome",
      PREVIEW_BROWSER: "/opt/legacy/chrome",
    });
    expect(candidates[0]).toBe("/opt/pi/chrome");
    expect(candidates[1]).toBe("/opt/legacy/chrome");
  });

  it("fails with a clear no-browser error and every launcher problem", async () => {
    let attempts = 0;
    const fake = {
      launch: async () => {
        attempts += 1;
        throw new Error("launch refused");
      },
    };
    await expect(launchBrowser(fake)).rejects.toThrow("no Chromium to drive");
    await expect(launchBrowser(fake)).rejects.toThrow("launch refused");
    expect(attempts).toBeGreaterThan(0);
  });
});
