# @mystery4f/pi-boot

Atomic, content-addressed esbuild bundle preparation for Pi plugins.

Pi loads extensions through jiti, so a TypeScript source tree costs one transform per file on
every start. `@mystery4f/pi-boot` gives a plugin a tiny boot entry that reuses a compiled bundle
when the source has not changed and rebuilds it when it has.

## Compatibility

`0.1.x` releases stay compatible with the `prepareBundle` API documented below; breaking API changes move to `0.2.0`. Requires Node >= 22.19.

## Usage

```ts
import { prepareBundle } from "@mystery4f/pi-boot";

const bundle = await prepareBundle({ root: import.meta.dirname });
const mod = await import(bundle.bundleUrl);
```

The plugin keeps a thin boot entry that performs the dynamic import; the package owns freshness,
esbuild bundling, `import.meta.url` rewriting, content-addressed bundle names, atomic writes, and
non-destructive cleanup.

## API

### `prepareBundle(options)`

Returns `{ bundleUrl, rebuilt }`.

| Option | Default | Meaning |
| --- | --- | --- |
| `root` | required | Absolute path to the plugin root containing `src/`. |
| `sourceDir` | `"src"` | Source directory relative to `root`. |
| `entry` | `"src/index.ts"` | Entry file relative to `root`. |
| `outDir` | `"dist"` | Bundle output directory relative to `root`. |
| `target` | `"node22"` | esbuild target. |
| `keep` | `3` | Number of recent bundles kept during cleanup. |

The package declares only `esbuild`. Peer packages stay external so jiti supplies the plugin's
actual `@earendil-works/pi-*` aliases.

## Install note

Do not install with `--no-optional`: esbuild ships platform binaries as optional dependencies.
