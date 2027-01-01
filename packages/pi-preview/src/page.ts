/**
 * Turns captured panel or transcript frames into a standalone HTML page: a pi
 * terminal window whose height follows its actual content, with a caption bar
 * (step + action → result), a spotlight focus row, a demo-fixture badge, the
 * current keycap, an optional composer and a contextual hint.
 */

import { PALETTE } from "./theme.js";

// biome-ignore lint/suspicious/noControlCharactersInRegex: matches ANSI SGR colour sequences on purpose
const ESCAPE = /\u001b\[([0-9;]*)m/g;

const escapeHtml = (text: string | number): string =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const hex = (r: number, g: number, b: number): string =>
  `#${[r, g, b].map((part) => part.toString(16).padStart(2, "0")).join("")}`;

export interface AnsiStyle {
  fg: string | null;
  bg: string | null;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  inverse: boolean;
  strike: boolean;
}

export interface AnsiRun {
  text: string;
  style: AnsiStyle;
}

/** Apply one SGR parameter list to the running style. */
function apply(params: number[], style: AnsiStyle): void {
  for (let index = 0; index < params.length; index += 1) {
    const code = params[index];
    if (code === 1) style.bold = true;
    else if (code === 22) style.bold = false;
    else if (code === 3) style.italic = true;
    else if (code === 23) style.italic = false;
    else if (code === 4) style.underline = true;
    else if (code === 24) style.underline = false;
    else if (code === 7) style.inverse = true;
    else if (code === 27) style.inverse = false;
    else if (code === 9) style.strike = true;
    else if (code === 29) style.strike = false;
    else if (code === 38 && params[index + 1] === 2) {
      style.fg = hex(params[index + 2] ?? 0, params[index + 3] ?? 0, params[index + 4] ?? 0);
      index += 4;
    } else if (code === 48 && params[index + 1] === 2) {
      style.bg = hex(params[index + 2] ?? 0, params[index + 3] ?? 0, params[index + 4] ?? 0);
      index += 4;
    } else if (code === 39) style.fg = null;
    else if (code === 49) style.bg = null;
  }
}

/** Split one coloured line into `{ text, style }` runs. */
export function ansiRuns(line: string): AnsiRun[] {
  const style: AnsiStyle = {
    fg: null,
    bg: null,
    bold: false,
    italic: false,
    underline: false,
    inverse: false,
    strike: false,
  };
  const runs: AnsiRun[] = [];
  let index = 0;
  const push = (text: string) => {
    if (text !== "") runs.push({ text, style: { ...style } });
  };
  for (const match of line.matchAll(ESCAPE)) {
    push(line.slice(index, match.index));
    apply(
      (match[1] ?? "").split(";").map((value) => Number(value)),
      style,
    );
    index = match.index + match[0].length;
  }
  push(line.slice(index));
  return runs;
}

function css(runStyle: AnsiStyle): string {
  const { fg, bg, bold, italic, underline, inverse, strike } = runStyle;
  const rules: string[] = [];
  const foreground = inverse ? bg : fg;
  const background = inverse ? fg : bg;
  if (foreground !== null) rules.push(`color:${foreground}`);
  if (background !== null) rules.push(`background-color:${background}`);
  if (bold) rules.push("font-weight:700");
  if (italic) rules.push("font-style:italic");
  const decorations = [underline ? "underline" : "", strike ? "line-through" : ""].join(" ").trim();
  if (decorations !== "") rules.push(`text-decoration:${decorations}`);
  return rules.join(";");
}

function lineHtml(line: string): string {
  return ansiRuns(line)
    .map((run) => {
      const style = css(run.style);
      const text = escapeHtml(run.text);
      return style === "" ? text : `<span style="${style}">${text}</span>`;
    })
    .join("");
}

export const MONO_FONT_STACK =
  '"Cascadia Mono", "Cascadia Code", "JetBrains Mono", "DejaVu Sans Mono", monospace';
export const CAPTION_FONT_STACK = '"Segoe UI", "Noto Sans", system-ui, sans-serif';

export interface PageFonts {
  mono?: string;
  sans?: string;
  faceCss?: string;
}

export interface PageEditor {
  text: string;
  hint?: string;
  below?: string;
}

export interface PageFocus {
  contains: string;
}

export interface TerminalPageOptions {
  lines: string[];
  title: string;
  step?: string | number;
  action?: string;
  result?: string;
  hint?: string;
  editor?: PageEditor;
  badge?: string;
  fixture?: boolean;
  focus?: boolean | string[] | PageFocus;
  spotlight?: boolean;
  fonts?: PageFonts;
}

function focusMatches(line: string, focus: boolean | string[] | PageFocus | undefined): boolean {
  if (focus === undefined || focus === false) return false;
  if (focus === true) return true;
  if (Array.isArray(focus)) return true;
  if (typeof focus.contains === "string") return line.includes(focus.contains);
  return false;
}

function rowsHtml(lines: string[], focus: boolean | string[] | PageFocus | undefined): string {
  const hasFocus = focus !== undefined && focus !== null && focus !== false;
  return lines
    .map((line) => {
      const focused = hasFocus && focusMatches(line, focus);
      return `<div class="row${focused ? " focus" : ""}">${lineHtml(line) || " "}</div>`;
    })
    .join("\n");
}

function badgeHtml(badge: string | undefined, fixture: boolean | undefined): string {
  const parts: string[] = [];
  if (fixture === true) parts.push(`<span class="fixture">demo fixture</span>`);
  if (badge !== undefined && badge !== "")
    parts.push(`<span class="keycap">${escapeHtml(badge)}</span>`);
  return parts.join("");
}

function captionHtml({
  step,
  action,
  result,
}: Pick<TerminalPageOptions, "step" | "action" | "result">): string {
  if (action === undefined && result === undefined) return "";
  const number = step === undefined ? "" : `<span class="num">${escapeHtml(step)}</span>`;
  const left = action === undefined ? "" : `<span class="action">${escapeHtml(action)}</span>`;
  const arrow = action !== undefined && result !== undefined ? `<span class="arrow">→</span>` : "";
  const right = result === undefined ? "" : `<span class="result">${escapeHtml(result)}</span>`;
  return `<div class="caption">${number}${left}${arrow}${right}</div>`;
}

function editorHtml(editor: PageEditor | undefined): string {
  if (editor === undefined) return "";
  const hint = editor.hint ? `<div class="editor-line hint">${escapeHtml(editor.hint)}</div>` : "";
  const below = editor.below
    ? `<div class="editor-line below">${escapeHtml(editor.below)}</div>`
    : "";
  return `<div class="editor">
      <div class="editor-line"><span class="prompt">❯</span><span class="typed">${escapeHtml(editor.text)}</span><span class="caret"></span></div>
      ${hint}${below}
    </div>`;
}

function hintHtml(hint: string | undefined): string {
  if (hint === undefined || hint === "") return "";
  return `<div class="hint-bar">${escapeHtml(hint)}</div>`;
}

function html({
  lines,
  title,
  step,
  action,
  result,
  hint,
  editor,
  badge,
  fixture,
  focus,
  spotlight,
  fonts,
}: TerminalPageOptions): string {
  const caption = captionHtml({ step, action, result });
  const side = badgeHtml(badge, fixture);
  const accent = spotlight === true ? " spotlight" : "";
  const hasFocus = focus !== undefined && focus !== null && focus !== false ? " has-focus" : "";
  const mono = fonts?.mono ?? MONO_FONT_STACK;
  const sans = fonts?.sans ?? CAPTION_FONT_STACK;
  const faceCss = fonts?.faceCss ?? "";
  const faceBlock = faceCss === "" ? "" : `${faceCss}\n`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
${faceBlock}  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #0d0c12; }
  body { font-family: ${mono}; color: ${PALETTE.text}; }
  .stage { display: inline-block; padding: 24px; background: #0d0c12; }
  .window {
    border: 1px solid #453f58;
    border-radius: 12px;
    overflow: hidden;
    background: #27232f;
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.45);
    display: inline-block;
    min-width: 280px;
  }
  .window.spotlight {
    border-color: #b387e0;
    box-shadow: 0 0 0 2px rgba(206, 129, 213, 0.28), 0 18px 60px rgba(180, 120, 230, 0.22);
  }
  .bar {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 18px;
    background: #2d283a;
    border-bottom: 1px solid #3f3952;
    min-height: 44px;
  }
  .brand {
    flex: none;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.02em;
    color: ${PALETTE.accent};
  }
  .title { flex: 1; font-size: 13px; color: #b9b6c5; white-space: nowrap; }
  .side { display: flex; align-items: center; gap: 8px; flex: none; }
  .keycap {
    font-size: 13px;
    font-weight: 700;
    color: #f4ecff;
    background: #4a3a66;
    border: 1px solid #7860a0;
    border-radius: 6px;
    padding: 2px 9px;
    white-space: nowrap;
  }
  .fixture {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #f6c177;
    background: rgba(183, 121, 31, 0.18);
    border: 1px solid #b7791f;
    border-radius: 999px;
    padding: 2px 8px;
    white-space: nowrap;
  }
  .caption {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 12px 18px 13px;
    background: #322b42;
    border-bottom: 1px solid #4a415e;
    font-family: ${sans};
    font-size: 20px;
    line-height: 1.35;
    white-space: nowrap;
  }
  .num {
    font-family: ${mono};
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.08em;
    color: #d6a4e2;
    border: 1px solid #6f5a85;
    border-radius: 5px;
    padding: 1px 6px;
  }
  .action { font-weight: 700; color: #faf7ff; }
  .arrow { color: ${PALETTE.accent}; font-weight: 700; }
  .result { color: #cdc8da; }
  .screen {
    padding: 18px 22px 20px;
    font-size: 17px;
    line-height: 1.38;
    background: #27232f;
    color: ${PALETTE.text};
  }
  .row { min-height: 1.38em; white-space: pre; }
  .screen.has-focus .row:not(.focus) { opacity: 0.72; }
  .screen.has-focus .row.focus {
    opacity: 1;
    background: rgba(206, 129, 213, 0.22);
    box-shadow: inset 3px 0 0 ${PALETTE.accent};
  }
  .editor {
    padding: 12px 22px 13px;
    border-top: 1px solid #3f3952;
    background: #27232f;
    font-size: 16px;
    line-height: 1.45;
  }
  .editor-line { white-space: pre-wrap; }
  .prompt { color: ${PALETTE.accent}; font-weight: 700; margin-right: 10px; }
  .typed { color: #faf7ff; }
  .caret {
    display: inline-block;
    width: 8px;
    height: 17px;
    margin-left: 3px;
    vertical-align: -3px;
    background: ${PALETTE.accent};
  }
  .below { color: #8f8b9d; font-size: 12.5px; margin-top: 2px; }
  .hint { color: #a6a1b5; }
  .hint-bar {
    padding: 9px 18px 11px;
    border-top: 1px solid #3f3952;
    background: #2d283a;
    color: #b0abbe;
    font-size: 13px;
    line-height: 1.4;
    white-space: nowrap;
  }
</style>
</head>
<body>
  <div class="stage">
    <div class="window${accent}">
      <div class="bar">
        <span class="brand">Pi</span>
        <span class="title">${escapeHtml(title)}</span>
        <span class="side">${side}</span>
      </div>
      ${caption}
      <div class="screen${hasFocus}">
${rowsHtml(lines, focus)}
      </div>
      ${editorHtml(editor)}
      ${hintHtml(hint)}
    </div>
  </div>
</body>
</html>`;
}

export function terminalPage(options: TerminalPageOptions): string {
  return html(options);
}
