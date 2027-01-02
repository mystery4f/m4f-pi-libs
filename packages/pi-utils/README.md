# @mystery4f/pi-utils

Pure, zero-dependency helpers shared by Pi plugins.

The package has no runtime dependencies. Requires Node >= 22.19.

## Usage

```ts
import { deviceName, normalizeDeviceName } from "@mystery4f/pi-utils";

normalizeDeviceName("My Laptop/PC"); // "my-laptop-pc"
deviceName(); // PI_DEVICE_NAME when set, otherwise the hostname
```

## API

### `normalizeDeviceName(candidate)`

Lowercases a machine name and folds unsafe characters to `-`, stripping leading and trailing
separators. Returns `"unknown"` when nothing usable remains.

### `deviceName(raw?)`

Normalizes `raw` — defaulting to `process.env.PI_DEVICE_NAME` — and falls back to the hostname when
the value is missing or blank.
