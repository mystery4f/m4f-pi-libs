import { describe, expect, it } from "vitest";
import { parseArgs } from "../src/cli.js";

describe("cli", () => {
  it("defaults to render", () => {
    expect(parseArgs(["render"])).toEqual({
      command: "render",
      outDir: ".tmp/pi-preview",
      scale: 1,
      help: false,
    });
    expect(parseArgs(["--out", "out"])).toMatchObject({ command: "render", outDir: "out" });
  });

  it("parses render overrides", () => {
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
    ).toMatchObject({
      command: "render",
      outDir: "out",
      htmlDir: "html",
      scale: 2,
      browser: "/chrome",
      frames: "frames.json",
    });
  });

  it("parses gif, check and compare", () => {
    expect(
      parseArgs(["gif", "--frames-dir", "frames", "--out", "x.gif", "--delay", "100"]),
    ).toMatchObject({
      command: "gif",
      framesDir: "frames",
      out: "x.gif",
      delay: 100,
    });
    expect(parseArgs(["check", "--gif", "x.gif", "--max-bytes", "10"])).toMatchObject({
      command: "check",
      gif: "x.gif",
      maxBytes: 10,
    });
    expect(parseArgs(["compare", "--actual", "a.png", "--baseline", "b.png"])).toMatchObject({
      command: "compare",
      actual: "a.png",
      baseline: "b.png",
      threshold: 0.99,
    });
  });

  it("rejects bad scale, missing values and unknown flags", () => {
    expect(() => parseArgs(["--scale", "nope"])).toThrow("invalid --scale");
    expect(() => parseArgs(["--nope"])).toThrow("unknown option");
    expect(() => parseArgs(["gif", "--frames-dir", "frames"])).toThrow(
      "gif needs --frames-dir and --out",
    );
  });
});
