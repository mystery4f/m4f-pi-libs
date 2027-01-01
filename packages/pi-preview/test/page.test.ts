import { describe, expect, it } from "vitest";
import { ansiRuns, terminalPage } from "../src/page.js";

describe("page", () => {
  it("renders title, caption, spotlight and keycap", () => {
    const html = terminalPage({
      title: "~/work/storefront  ·  /pretty-task-tasks",
      lines: ["\u001b[38;2;206;129;213m●\u001b[39m running"],
      step: "01",
      action: "open tasks",
      result: "5 running",
      badge: "Shift+↓",
      fixture: true,
      spotlight: true,
    });
    expect(html).toContain("<title>~/work/storefront  ·  /pretty-task-tasks</title>");
    expect(html).toContain('<span class="num">01</span>');
    expect(html).toContain('<span class="action">open tasks</span>');
    expect(html).toContain('<span class="arrow">→</span>');
    expect(html).toContain('<span class="keycap">Shift+↓</span>');
    expect(html).toContain('<span class="fixture">demo fixture</span>');
    expect(html).toContain('<div class="window spotlight">');
    expect(html).toContain("color:#ce81d5");
  });

  it("marks only the focused row", () => {
    const html = terminalPage({
      title: "t",
      lines: ["one", "two"],
      focus: { contains: "two" },
    });
    expect(html).toContain('<div class="screen has-focus">');
    expect(html).toContain('<div class="row focus">two</div>');
    expect(html).toContain('<div class="row">one</div>');
  });

  it("renders editor and hint", () => {
    const html = terminalPage({
      title: "t",
      lines: [],
      editor: { text: "hello", hint: "type more", below: "below" },
      hint: "press enter",
    });
    expect(html).toContain('class="prompt">❯</span>');
    expect(html).toContain("hello");
    expect(html).toContain("type more");
    expect(html).toContain("below");
    expect(html).toContain("press enter");
  });

  it("splits SGR runs including 24-bit colours and inverse", () => {
    const runs = ansiRuns("\u001b[38;2;1;2;3mred\u001b[39m plain");
    expect(runs).toHaveLength(2);
    expect(runs[0]?.style.fg).toBe("#010203");
    expect(runs[0]?.text).toBe("red");
    expect(runs[1]?.text).toBe(" plain");
  });

  it("accepts a font injection hook", () => {
    const html = terminalPage({
      title: "t",
      lines: ["x"],
      fonts: {
        mono: '"Test Mono", monospace',
        sans: '"Test Sans", sans-serif',
        faceCss: '@font-face { font-family: "Test Mono"; src: url("test.woff2"); }',
      },
    });
    expect(html).toContain('@font-face { font-family: "Test Mono"');
    expect(html).toContain('font-family: "Test Mono", monospace');
  });
});
