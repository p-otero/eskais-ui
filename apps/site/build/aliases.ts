import { fileURLToPath } from "node:url"

const fromRoot = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))

/** The consumer's import paths, onto this repository's registry. */
const aliases = [
  { find: /^@\/components\/ui\/(.*)$/, replacement: `${fromRoot("registry/ui")}/$1` },
  { find: /^@\/lib\/(.*)$/, replacement: `${fromRoot("registry/lib")}/$1` },
  { find: /^@\/components\/(?!ui\/)(.*)$/, replacement: `${fromRoot("registry/blocks")}/$1` },
]

export { aliases }
