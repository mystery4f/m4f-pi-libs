# m4f-pi-libs

Shared Pi ecosystem libraries under the `@mystery4f/pi-*` npm scope.

## Packages

| Package | What it does |
| --- | --- |
| [@mystery4f/pi-boot](packages/pi-boot) | Atomic, content-addressed esbuild bundle preparation for Pi plugins. |
| [@mystery4f/pi-preview](packages/pi-preview) | Pi-style terminal preview pages, screenshots and deterministic text snapshots. |
| [@mystery4f/pi-settings](packages/pi-settings) | JSON Schema driven settings: config files, collections, validation, layered resolution, document edits and a schema-driven draft editor. |
| [@mystery4f/pi-utils](packages/pi-utils) | Pure, zero-dependency helpers shared by Pi plugins. |

## Development

A fresh clone has no dependencies. Use the pinned Node line and npm:

```sh
npm ci
npm run check
npm run lint
npm run test
npm run build
```

Each package owns its own `check`, `test`, and `build` scripts. The root scripts fan out
across the workspace so a package's checks can run without touching its siblings.

## Releases

Versions are independent and managed with [Changesets](https://github.com/changesets/changesets).
A release uses package-prefixed tags such as `@mystery4f/pi-boot@0.1.0`. Scoped packages publish
with public access and provenance through the per-package publish workflow.


Before a package's first release, verify the npm identity with `npm whoami --registry=https://registry.npmjs.org`; the `@mystery4f` scope must be used by `mystery4f`. A new package cannot have a Trusted Publisher until it exists, so publish its first version through staged publishing and approve it manually. After that, configure the package's Trusted Publisher for its publish workflow; later tag-triggered releases use OIDC provenance without a token.
To prepare a release:

```sh
npm run changeset
npm run version-packages
npm run tag
git push --follow-tags
```

The matching tag starts the package's publish workflow. No package depends on another package in
this workspace.
