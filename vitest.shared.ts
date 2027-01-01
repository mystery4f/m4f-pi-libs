/**
 * Shared Vitest defaults for every package in this workspace.
 * A package's `vitest.config.ts` spreads this; package-specific include
 * patterns or setup files stay in that package.
 */
export const sharedTest = {
  environment: "node" as const,
  include: ["test/**/*.test.ts"],
  clearMocks: true,
};
