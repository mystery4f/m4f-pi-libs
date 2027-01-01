/**
 * Frame-level text snapshots for the preview gate: every frame as plain rows,
 * with a header carrying the label and row count.
 *
 * `formatFrames` is the writer; `parseFrameText` reads it back using the row
 * count rather than a blank line, because blank rows are content too.
 */

export interface TextFrame {
  label: string;
  lines: string[];
}

export interface FrameDiff {
  changed: string[];
  added: string[];
  removed: string[];
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: strips ANSI SGR colour sequences on purpose
const ANSI = /\u001b\[[0-9;]*m/g;
const HEADER = /^===== (.+) \((\d+) rows\) =====$/;

/** ANSI colours are invisible in a console dump and only make columns drift. */
export function stripAnsi(line: string): string {
  return line.replace(ANSI, "").trimEnd();
}

/** True when a line carries no visible text, ANSI colours included. */
export function isBlankLine(line: string): boolean {
  return stripAnsi(line).trim() === "";
}

/**
 * Trim the blank tail a terminal-height render leaves behind and collapse
 * runs of blank rows to one, so a screenshot follows its content instead of
 * a fixed viewport.
 */
export function cropBlankLines(lines: readonly string[]): string[] {
  const kept: string[] = [];
  for (const line of lines) {
    if (isBlankLine(line)) {
      if (kept.length === 0 || isBlankLine(kept.at(-1) ?? "")) continue;
      kept.push("");
    } else {
      kept.push(line);
    }
  }
  while (kept.length > 0 && isBlankLine(kept.at(-1) ?? "")) kept.pop();
  return kept;
}

/** The dump's own text: a header per frame with its row count, then the rows. */
export function formatFrames(frames: readonly TextFrame[]): string {
  const out: string[] = [];
  for (const frame of frames) {
    out.push(`\n===== ${frame.label} (${String(frame.lines.length)} rows) =====`);
    for (const line of frame.lines) out.push(stripAnsi(line));
  }
  return `${out.join("\n")}\n`;
}

/** Read `formatFrames` output back into frames. */
export function parseFrameText(text: string): TextFrame[] {
  const lines = text.split("\n");
  const frames: TextFrame[] = [];
  for (let at = 0; at < lines.length; ) {
    const header = HEADER.exec(lines[at] ?? "");
    if (header === null) {
      at += 1;
      continue;
    }
    const rows = Number(header[2]);
    frames.push({ label: header[1] ?? "", lines: lines.slice(at + 1, at + 1 + rows) });
    at += rows + 1;
  }
  return frames;
}

/** True when two frames have the same rows, blank rows included. */
function sameLines(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((line, index) => line === right[index]);
}

/**
 * Compare two formatted dumps and name every frame that changed, appeared or
 * disappeared. The order follows the current dump for changed and added
 * frames, and the old dump for removed frames.
 */
export function diffFrameText(beforeText: string, afterText: string): FrameDiff {
  const before = new Map(parseFrameText(beforeText).map((frame) => [frame.label, frame.lines]));
  const after = new Map(parseFrameText(afterText).map((frame) => [frame.label, frame.lines]));
  const changed: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  for (const [label, lines] of after) {
    const old = before.get(label);
    if (old === undefined) added.push(label);
    else if (!sameLines(old, lines)) changed.push(label);
  }
  for (const label of before.keys()) {
    if (!after.has(label)) removed.push(label);
  }
  return { changed, added, removed };
}

/** One line naming every differing frame, for a gate's error output. */
export function formatFrameDiff(diff: FrameDiff): string {
  const parts: string[] = [];
  if (diff.changed.length > 0)
    parts.push(`${String(diff.changed.length)} changed: ${diff.changed.join(", ")}`);
  if (diff.added.length > 0)
    parts.push(`${String(diff.added.length)} added: ${diff.added.join(", ")}`);
  if (diff.removed.length > 0)
    parts.push(`${String(diff.removed.length)} removed: ${diff.removed.join(", ")}`);
  return parts.length === 0
    ? "preview frames match."
    : `preview frames differ — ${parts.join("; ")}`;
}
