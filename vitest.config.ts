import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"
import { BaseSequencer, type TestSpecification } from "vitest/node"

const root = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// Perf: schedule long-running integration/compiler suites first even on cold CI runs (no Vitest duration cache) so
// they start at t=0 on their own cores instead of landing in the tail after fast files finish.
const heavyTestPatterns = [
  /packages\/mockup\/test\/(integration|npm|levels)\.test\.ts$/u,
  /test\/markdown-editor-fidelity\.test\.tsx$/u,
  /packages\/app-sdk\/test\/cli\/load-module\.test\.ts$/u,
  /test\/app-sdk-(package|skill-samples)\.test\.ts$/u,
]

function heavyRank(spec: TestSpecification): number {
  const normalized = spec.moduleId.replaceAll("\\", "/")
  const index = heavyTestPatterns.findIndex((pattern) => pattern.test(normalized))
  return index === -1 ? heavyTestPatterns.length : index
}

class HeavyFirstSequencer extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    // oxlint-disable-next-line unicorn/no-array-sort -- BaseSequencer.sort is Vitest's sequencer method, not Array#sort
    const sorted = await super.sort(files)
    return sorted.toSorted((a, b) => heavyRank(a) - heavyRank(b))
  }
}

const alias = {
  "@/lib": root("./registry/lib"),
  "@/components/ui": root("./registry/ui"),
  "@/components": root("./registry/blocks"),
  "@eskais/app-sdk/locales": root("./packages/app-sdk/locales"),
  "@eskais/app-sdk/features/react": root("./packages/app-sdk/src/react/entry/features.ts"),
  "@eskais/app-sdk/settings/react": root("./packages/app-sdk/src/react/entry/settings.ts"),
  "@eskais/app-sdk/history/react": root("./packages/app-sdk/src/react/entry/history.ts"),
  "@eskais/app-sdk/blocks/react": root("./packages/app-sdk/src/react/entry/blocks.ts"),
  "@eskais/app-sdk/files/react": root("./packages/app-sdk/src/react/entry/files.ts"),
  "@eskais/app-sdk/live/react": root("./packages/app-sdk/src/react/entry/live.ts"),
  "@eskais/app-sdk/auth/react": root("./packages/app-sdk/src/react/entry/auth.ts"),
  "@eskais/app-sdk/features": root("./packages/app-sdk/src/entry/features.ts"),
  "@eskais/app-sdk/settings": root("./packages/app-sdk/src/entry/settings.ts"),
  "@eskais/app-sdk/i18n": root("./packages/app-sdk/src/entry/i18n.ts"),
  "@eskais/app-sdk/spring": root("./packages/app-sdk/src/entry/spring.ts"),
  "@eskais/app-sdk/history": root("./packages/app-sdk/src/entry/history.ts"),
  "@eskais/app-sdk/blocks": root("./packages/app-sdk/src/entry/blocks.ts"),
  "@eskais/app-sdk/files": root("./packages/app-sdk/src/entry/files.ts"),
  "@eskais/app-sdk/live": root("./packages/app-sdk/src/entry/live.ts"),
  "@eskais/app-sdk/auth": root("./packages/app-sdk/src/entry/auth.ts"),
  "@eskais/app-sdk/react": root("./packages/app-sdk/src/react/index.ts"),
  "@eskais/app-sdk/appearance": root("./packages/app-sdk/src/appearance/light.ts"),
  "@eskais/app-sdk/next/server": root("./packages/app-sdk/src/next/server/index.ts"),
  "@eskais/app-sdk/openapi": root("./packages/app-sdk/src/openapi/index.ts"),
  "@eskais/app-sdk/vite": root("./packages/app-sdk/src/vite/index.ts"),
  "@eskais/app-sdk/query": root("./packages/app-sdk/src/query/index.ts"),
  "@eskais/app-sdk/testing": root("./packages/app-sdk/src/testing/index.ts"),
  "@eskais/app-sdk/next": root("./packages/app-sdk/src/next/index.ts"),
  "@eskais/app-sdk": root("./packages/app-sdk/src/index.ts"),
}

// Spec: `.test.ts` files run in pure Node by default (no jsdom boot, no DOM setupFiles) in `forks` for full process
// isolation (e.g. `process.env.TZ` and native module loading without VM realm quirks). Only these existing `.test.ts`
// files exercise browser globals (`document`, `window`, `localStorage`, `location`) and join the `dom` project
// alongside `.test.tsx` files.
const domTsTests = [
  "test/theme-order.test.ts",
  "packages/app-sdk/test/appearance/appearance.test.ts",
  "packages/app-sdk/test/backend/backend-session.test.ts",
  "packages/app-sdk/test/files/download.test.ts",
  "packages/app-sdk/test/i18n/app-locale.test.ts",
  "packages/app-sdk/test/navigation/define-shortcuts.test.ts",
  "packages/app-sdk/test/navigation/router.test.ts",
  "packages/app-sdk/test/session/idle-timeout.test.ts",
  "packages/app-sdk/test/session/shared-session-end.test.ts",
  "packages/app-sdk/test/settings/settings.test.ts",
  "packages/app-sdk/test/testing/browser-harness.test.ts",
  "packages/app-sdk/test/testing/e2e-helpers.test.ts",
  "packages/app-sdk/test/upload/chunked.test.ts",
  "packages/app-sdk/test/upload/transports.test.ts",
  "packages/app-sdk/test/upload/upload-auth.test.ts",
  "packages/app-sdk/test/upload/upload-session.test.ts",
  "test/audio-level.test.ts",
  "test/live-sky-engine.test.ts",
  "test/live-sky-idle.test.ts",
  "test/site-early-appearance.test.ts",
  "test/site-seo.test.ts",
  "test/sky-photo-worker.test.ts",
  "test/theme-observers.test.ts",
  "test/dj-booth-stage.test.ts",
  "test/three-stage.test.ts",
]

// Workaround: tests that mutate `process.env.TZ` across tests need process isolation (`forks`) rather than `threads`.
// Spec: a fixture project's own tests are what `app-sdk migrate` rewrites, not tests of this repository.
const fixtureTests = ["packages/*/test/fixtures/**"]
const forkNodeTests = ["test/values-format.test.ts"]

// Workaround: tests that stub `globalThis.document` or rely on cross-realm `FormData`/structured DOM prototypes under
// jsdom stay in `forks` (jsdom's VM global marks `document` non-configurable under `vmForks`).
const forkDomTests = ["test/app-sdk-locale-ssr.test.tsx", "test/resource-amounts.test.tsx"]

export default defineConfig({
  resolve: { alias },
  test: {
    css: false,
    // Workaround: Vite can't resolve a `file:` URL outside the project on Linux. The module App SDK's command line
    // bundles and imports goes to Node, as it does when it's installed.
    server: { deps: { external: [/\.eskais-app-sdk/u] } },
    // Perf: one worker per physical core. With one per logical core, beside the tests that start TypeScript, Bun and
    // Chrome, a test took three to five times its time alone and the slowest passed their timeouts on a busy machine.
    maxWorkers: "50%",
    sequence: { sequencer: HeavyFirstSequencer },
    globalSetup: ["./test/repo-leak-guard.ts"],
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          pool: "threads",
          setupFiles: [],
          include: ["test/**/*.test.ts", "packages/*/test/**/*.test.ts"],
          exclude: [...domTsTests, ...forkNodeTests, ...fixtureTests],
        },
      },
      {
        extends: true,
        test: {
          name: "node-fork",
          environment: "node",
          pool: "forks",
          setupFiles: [],
          include: forkNodeTests,
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "jsdom",
          // Perf: create jsdom once per worker process while preserving per-file VM isolation.
          pool: "vmForks",
          setupFiles: ["./test/setup.ts"],
          include: ["test/**/*.test.tsx", "packages/*/test/**/*.test.tsx", ...domTsTests],
          exclude: [...forkDomTests, ...fixtureTests],
        },
      },
      {
        extends: true,
        test: {
          name: "dom-fork",
          environment: "jsdom",
          pool: "forks",
          setupFiles: ["./test/setup.ts"],
          include: forkDomTests,
        },
      },
    ],
  },
})
