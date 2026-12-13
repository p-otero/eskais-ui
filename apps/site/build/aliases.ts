import { fileURLToPath } from "node:url"

const fromRoot = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))

/** The consumer's import paths, onto this repository's registry. */
const aliases = [
  { find: /^@\/components\/ui\/(.*)$/, replacement: `${fromRoot("registry/ui")}/$1` },
  { find: /^@\/lib\/(.*)$/, replacement: `${fromRoot("registry/lib")}/$1` },
  { find: /^@\/components\/(?!ui\/)(.*)$/, replacement: `${fromRoot("registry/blocks")}/$1` },
  { find: /^@eskais\/app-sdk\/locales\/(.+)$/, replacement: fromRoot("packages/app-sdk/locales/$1") },
  { find: /^@eskais\/app-sdk$/, replacement: fromRoot("packages/app-sdk/src/index.ts") },
  { find: /^@eskais\/app-sdk\/react$/, replacement: fromRoot("packages/app-sdk/src/react/index.ts") },
  { find: /^@eskais\/app-sdk\/openapi$/, replacement: fromRoot("packages/app-sdk/src/openapi/index.ts") },
]

export { aliases }
