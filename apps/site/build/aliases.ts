import { fileURLToPath } from "node:url"

const fromRoot = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))

/** The consumer's import paths, onto this repository's registry. */
const aliases = [
  { find: /^@\/components\/ui\/(.*)$/, replacement: `${fromRoot("registry/ui")}/$1` },
  { find: /^@\/lib\/(.*)$/, replacement: `${fromRoot("registry/lib")}/$1` },
  { find: /^@\/components\/(?!ui\/)(.*)$/, replacement: `${fromRoot("registry/blocks")}/$1` },
  { find: /^@eskais\/app-sdk\/locales\/(.+)$/, replacement: fromRoot("packages/app-sdk/locales/$1") },
  { find: /^@eskais\/app-sdk$/, replacement: fromRoot("packages/app-sdk/src/index.ts") },
  { find: /^@eskais\/app-sdk\/files$/, replacement: fromRoot("packages/app-sdk/src/entry/files.ts") },
  { find: /^@eskais\/app-sdk\/files\/react$/, replacement: fromRoot("packages/app-sdk/src/react/entry/files.ts") },
  { find: /^@eskais\/app-sdk\/live$/, replacement: fromRoot("packages/app-sdk/src/entry/live.ts") },
  { find: /^@eskais\/app-sdk\/live\/react$/, replacement: fromRoot("packages/app-sdk/src/react/entry/live.ts") },
  { find: /^@eskais\/app-sdk\/history$/, replacement: fromRoot("packages/app-sdk/src/entry/history.ts") },
  { find: /^@eskais\/app-sdk\/history\/react$/, replacement: fromRoot("packages/app-sdk/src/react/entry/history.ts") },
  { find: /^@eskais\/app-sdk\/features$/, replacement: fromRoot("packages/app-sdk/src/entry/features.ts") },
  {
    find: /^@eskais\/app-sdk\/features\/react$/,
    replacement: fromRoot("packages/app-sdk/src/react/entry/features.ts"),
  },
  { find: /^@eskais\/app-sdk\/settings$/, replacement: fromRoot("packages/app-sdk/src/entry/settings.ts") },
  { find: /^@eskais\/app-sdk\/i18n$/, replacement: fromRoot("packages/app-sdk/src/entry/i18n.ts") },
  { find: /^@eskais\/app-sdk\/spring$/, replacement: fromRoot("packages/app-sdk/src/entry/spring.ts") },
  {
    find: /^@eskais\/app-sdk\/settings\/react$/,
    replacement: fromRoot("packages/app-sdk/src/react/entry/settings.ts"),
  },
  { find: /^@eskais\/app-sdk\/auth$/, replacement: fromRoot("packages/app-sdk/src/entry/auth.ts") },
  { find: /^@eskais\/app-sdk\/auth\/react$/, replacement: fromRoot("packages/app-sdk/src/react/entry/auth.ts") },
  { find: /^@eskais\/app-sdk\/blocks$/, replacement: fromRoot("packages/app-sdk/src/entry/blocks.ts") },
  { find: /^@eskais\/app-sdk\/blocks\/react$/, replacement: fromRoot("packages/app-sdk/src/react/entry/blocks.ts") },
  { find: /^@eskais\/app-sdk\/react$/, replacement: fromRoot("packages/app-sdk/src/react/index.ts") },
  { find: /^@eskais\/app-sdk\/appearance$/, replacement: fromRoot("packages/app-sdk/src/appearance/light.ts") },
  { find: /^@eskais\/app-sdk\/openapi$/, replacement: fromRoot("packages/app-sdk/src/openapi/index.ts") },
]

export { aliases }
