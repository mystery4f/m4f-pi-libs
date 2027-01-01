/**
 * Minimal style hooks the settings renderer needs; the host maps them onto
 * its own theme.
 *
 * @author mystery4f <40482524+mystery4f@users.noreply.github.com>
 */

export type PageThemeToken =
  | "accent"
  | "muted"
  | "warning"
  | "success"
  | "error"
  | "text"
  | "border"
  | "title";

export interface SettingsPageTheme {
  fg(token: PageThemeToken, text: string): string;
  bold(text: string): string;
  inverse(text: string): string;
}

/** No-op theme for tests and plain-text rendering. */
export const PLAIN_SETTINGS_THEME: SettingsPageTheme = {
  fg: (_token, text) => text,
  bold: (text) => text,
  inverse: (text) => text,
};
