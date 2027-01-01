import type { JsonSchemaNode } from "../src/schema.js";
import { readSettingsSchema, type SettingsSchema } from "../src/schema.js";

export const FIXTURE_SCHEMA_JSON: JsonSchemaNode = {
  type: "object",
  "x-groups": [
    { id: "process", title: "PROCESS", tab: "Process" },
    { id: "shell", title: "SHELL", tab: "Shell" },
    { id: "shortcuts", title: "SHORTCUTS", tab: "Shortcuts" },
    { id: "wakebus", title: "WAKE BUS", tab: "Wake bus" },
    { id: "panel", title: "PANEL", tab: "Panel" },
  ],
  properties: {
    outputCapBytes: {
      type: "integer",
      minimum: 1,
      default: 20971520,
      "x-label": "Output cap",
      "x-summary": "Largest output file kept per task.",
      "x-group": "process",
      "x-control": "number",
      "x-env": "PI_PRETTY_TASK_OUTPUT_CAP_BYTES",
      "x-error": "must be a positive whole number of bytes",
    },
    maxRunningTasks: {
      type: "integer",
      minimum: 1,
      default: 20,
      "x-label": "Max running tasks",
      "x-summary": "How many background tasks may run at once.",
      "x-group": "process",
      "x-control": "number",
      "x-env": "PI_PRETTY_TASK_MAX_RUNNING_TASKS",
    },
    notify: {
      type: "string",
      enum: ["on", "off"],
      default: "on",
      "x-label": "Notify",
      "x-summary": "Announce a finished task in the session.",
      "x-group": "process",
      "x-control": "toggle",
      "x-env": "PI_PRETTY_TASK_NOTIFY",
    },
    posixShell: {
      type: "string",
      enum: ["inherit", "bash", "sh"],
      default: "bash",
      "x-label": "POSIX shell",
      "x-summary": "Shell used for commands on POSIX hosts.",
      "x-group": "shell",
      "x-control": "enum",
      "x-platform": "posix",
      "x-env": "PI_PRETTY_TASK_POSIX_SHELL",
    },
    shellPath: {
      type: "string",
      "x-label": "Windows shell path",
      "x-summary": "Path to the shell used on Windows.",
      "x-group": "shell",
      "x-control": "text",
      "x-platform": "win32",
      "x-env": "PI_PRETTY_TASK_SHELL_PATH",
    },
    shortcuts: {
      type: "object",
      properties: {
        tasks: {
          type: "string",
          "x-label": "Tasks shortcut",
          "x-summary": "Opens the task panel.",
          "x-group": "shortcuts",
          "x-control": "shortcut",
          "x-reload": true,
        },
        release: {
          type: "string",
          "x-label": "Release shortcut",
          "x-summary": "Lets a waiting command go.",
          "x-group": "shortcuts",
          "x-control": "shortcut",
          "x-reload": true,
        },
      },
    },
    wakebus: {
      type: "object",
      properties: {
        enabled: {
          type: "boolean",
          default: false,
          "x-label": "Wake bus",
          "x-summary": "Listen for external wake events.",
          "x-group": "wakebus",
          "x-control": "toggle",
          "x-reload": true,
        },
      },
    },
    panelHeight: {
      type: "integer",
      minimum: 10,
      maximum: 60,
      default: 20,
      "x-label": "Panel height",
      "x-summary": "Rows the task panel overlay occupies.",
      "x-group": "panel",
      "x-control": "number",
    },
  },
};

export function fixtureSchema(controls: readonly string[] = ["shortcut"]): SettingsSchema {
  return readSettingsSchema(FIXTURE_SCHEMA_JSON, { controls });
}
