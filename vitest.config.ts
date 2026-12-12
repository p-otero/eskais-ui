import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const root = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      "@/lib": root("./registry/lib"),
      "@/components/ui": root("./registry/ui"),
      "@/components": root("./registry/blocks"),
      "@eskais/app-sdk/locales": root("./packages/app-sdk/locales"),
      "@eskais/app-sdk/react": root("./packages/app-sdk/src/react/index.ts"),
      "@eskais/app-sdk/next/server": root("./packages/app-sdk/src/next/server/index.ts"),
      "@eskais/app-sdk/openapi": root("./packages/app-sdk/src/openapi/index.ts"),
      "@eskais/app-sdk/testing": root("./packages/app-sdk/src/testing/index.ts"),
      "@eskais/app-sdk/next": root("./packages/app-sdk/src/next/index.ts"),
      "@eskais/app-sdk": root("./packages/app-sdk/src/index.ts"),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    include: ["test/**/*.test.{ts,tsx}", "packages/*/test/**/*.test.{ts,tsx}"],
    css: false,
    // Workaround: Vite can't resolve a `file:` URL outside the project on Linux. The module App SDK's command line
    // bundles and imports goes to Node, as it does when it's installed.
    server: { deps: { external: [/\.eskais-app-sdk/u] } },
    // Perf: one worker per physical core. With one per logical core, beside the tests that start TypeScript, Bun and
    // Chrome, a test took three to five times its time alone and the slowest passed their timeouts on a busy machine.
    maxWorkers: "50%",
  },
})
