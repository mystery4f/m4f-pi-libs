import * as os from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { deviceName, normalizeDeviceName } from "../src/index.js";

const originalDeviceName = process.env.PI_DEVICE_NAME;

afterEach(() => {
  if (originalDeviceName === undefined) delete process.env.PI_DEVICE_NAME;
  else process.env.PI_DEVICE_NAME = originalDeviceName;
});

describe("normalizeDeviceName", () => {
  it("folds case and unsafe characters to hyphens", () => {
    expect(normalizeDeviceName("My Laptop/PC")).toBe("my-laptop-pc");
  });

  it("returns unknown when nothing usable remains", () => {
    expect(normalizeDeviceName("")).toBe("unknown");
    expect(normalizeDeviceName("  ///  ")).toBe("unknown");
    expect(normalizeDeviceName("...")).toBe("unknown");
  });

  it("strips leading and trailing separators", () => {
    expect(normalizeDeviceName("--my-box--")).toBe("my-box");
    expect(normalizeDeviceName("..foo..")).toBe("foo");
  });

  it("keeps dots, underscores and hyphens inside the name", () => {
    expect(normalizeDeviceName("Box_01.local")).toBe("box_01.local");
  });
});

describe("deviceName", () => {
  it("honors an explicit argument over the environment", () => {
    process.env.PI_DEVICE_NAME = "env-box";
    expect(deviceName("Explicit Box")).toBe("explicit-box");
  });

  it("uses PI_DEVICE_NAME when no argument is given", () => {
    process.env.PI_DEVICE_NAME = "  WSL Box  ";
    expect(deviceName()).toBe("wsl-box");
  });

  it("falls back to the hostname", () => {
    delete process.env.PI_DEVICE_NAME;
    expect(deviceName()).toBe(normalizeDeviceName(os.hostname()));
  });

  it("falls back to the hostname when the environment variable is blank", () => {
    process.env.PI_DEVICE_NAME = "   ";
    expect(deviceName()).toBe(normalizeDeviceName(os.hostname()));
  });
});
