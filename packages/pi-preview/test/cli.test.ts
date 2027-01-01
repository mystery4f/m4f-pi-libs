import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/cli.js";

describe("cli", () => {
  it("parses the render command and defaults", () => {
    expect(parseArgs(["render"])).toEqual({ outDir: ".tmp/pi-preview", scale: 1, help: false });
  });

  it("parses overrides", () => {
    expect(
      parseArgs([
        "render",
        "--out",
        "out",
        "--html-dir",
        "html",
        "--scale",
        "2",
        "--browser",
        "/chrome",
        "--frames",
        "frames.json",
      ]),
    ).toEqual({
      outDir: "out",
      htmlDir: "html",
      scale: 2,
      browser: "/chrome",
      frames: "frames.json",
      help: false,
    });
  });

  it("rejects bad scale and unknown flags", () => {
    expect(() => parseArgs(["--scale", "nope"])).toThrow("invalid --scale");
    expect(() => parseArgs(["--nope"])).toThrow("unknown option");
  });
});
