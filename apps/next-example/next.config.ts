import { fileURLToPath } from "node:url"

import type { NextConfig } from "next"

const root = fileURLToPath(new URL("../..", import.meta.url))

const config: NextConfig = {
  // Spec: the registry's components (`registry/ui`) and App SDK's sources sit outside this app, in the repository.
  turbopack: { root },
  outputFileTracingRoot: root,
  distDir: process.env.NEXT_EXAMPLE_DIST ?? ".next",
}

export default config
