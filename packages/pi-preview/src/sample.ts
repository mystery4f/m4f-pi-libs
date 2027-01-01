/**
 * A tiny built-in frame set for the CLI: enough to prove the chrome, caption,
 * spotlight and key hint work without any host manifest or fixture.
 */

import type { RenderShot } from "./render.js";

const accent = "\u001b[38;2;206;129;213m";
const green = "\u001b[38;2;159;214;140m";
const yellow = "\u001b[38;2;245;194;107m";
const dim = "\u001b[38;2;126;128;140m";
const reset = "\u001b[39m";

export const SAMPLE_SHOTS: readonly RenderShot[] = [
  {
    label: "sample-list",
    out: "sample-list.png",
    title: "~/work/storefront  ·  /pretty-task-tasks",
    step: "01",
    action: "open tasks",
    result: "5 running",
    badge: "Shift+↓",
    fixture: true,
    spotlight: true,
    lines: [
      `${accent}●${reset} ${green}bg-7h3q2${reset}  npm run dev               ${green}running${reset}  00:12:41`,
      `${accent}●${reset} ${green}bg-v5y1b${reset}  vite build --watch         ${green}running${reset}  00:03:18`,
      `${dim}○${reset} ${dim}bg-n3w9k  playwright test             waiting${reset}  00:00:44`,
      `${dim}○${reset} ${dim}bg-k2m4p  node scripts/seed.ts       exited 0${reset}  00:00:09`,
      "",
      `${dim}↑↓ select   enter detail   k kill   s stop all   q close${reset}`,
    ],
    focus: { contains: "bg-7h3q2" },
    hint: "The task panel follows the real pi panel; every row is live.",
  },
  {
    label: "sample-detail",
    out: "sample-detail.png",
    title: "~/work/storefront  ·  bg-7h3q2",
    step: "02",
    action: "open detail",
    result: "tail and exit code",
    badge: "Enter",
    fixture: true,
    lines: [
      `${accent}bg-7h3q2${reset}  npm run dev`,
      `${dim}cwd${reset}  /home/mystery/work/storefront`,
      "",
      `${green}ready${reset} - built in 412 ms`,
      `${dim}➜${reset}  Local:   ${accent}http://localhost:5173/${reset}`,
      `${yellow}warn${reset}  no test files matched "storefront.spec.ts"`,
      "",
      `${dim}$ echo $?${reset}`,
      "0",
    ],
    hint: "Press Esc to return to the task list.",
  },
];
