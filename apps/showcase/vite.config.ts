import { fileURLToPath } from "node:url"

import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import { reactCompiler } from "./react-compiler"

const fromRoot = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url))

export default defineConfig({
  plugins: [react(), process.env.REACT_COMPILER === "1" && reactCompiler(), tailwindcss()],
  build: {
    outDir: process.env.SHOWCASE_OUT_DIR ?? "dist",
    rolldownOptions: {
      preserveEntrySignatures: false,
      output: {
        keepNames: process.env.SHOWCASE_KEEP_NAMES === "1",
        // Perf: each ?demo= page loads apart; the chunks pages share would cut one into 50 to 140 requests, each paying the
        // vitals' 150 ms of 4G latency over HTTP/1.1 (about 1 s of LCP). Shared chunks under 60 KB go into their users
        // instead: 10 to 25 files, about 10% more bytes. Each copy registers with a shared runtime, so it runs once.
        codeSplitting: { experimentalInlineCommonChunks: { maxSize: 60_000, exclude: /\.css/ } },
      },
    },
  },
  resolve: {
    alias: [
      { find: /^@\/components\/ui\/(.*)$/, replacement: `${fromRoot("registry/ui")}/$1` },
      { find: /^@\/components\/(.*)$/, replacement: `${fromRoot("registry/blocks")}/$1` },
      { find: /^@\/lib\/(.*)$/, replacement: `${fromRoot("registry/lib")}/$1` },
      { find: /^@eskais\/app-sdk\/locales\/(.+)$/, replacement: fromRoot("packages/app-sdk/locales/$1") },
      { find: /^@eskais\/app-sdk$/, replacement: fromRoot("packages/app-sdk/src/index.ts") },
      { find: /^@eskais\/app-sdk\/files$/, replacement: fromRoot("packages/app-sdk/src/entry/files.ts") },
      { find: /^@eskais\/app-sdk\/files\/react$/, replacement: fromRoot("packages/app-sdk/src/react/entry/files.ts") },
      { find: /^@eskais\/app-sdk\/live$/, replacement: fromRoot("packages/app-sdk/src/entry/live.ts") },
      { find: /^@eskais\/app-sdk\/live\/react$/, replacement: fromRoot("packages/app-sdk/src/react/entry/live.ts") },
      { find: /^@eskais\/app-sdk\/history$/, replacement: fromRoot("packages/app-sdk/src/entry/history.ts") },
      {
        find: /^@eskais\/app-sdk\/history\/react$/,
        replacement: fromRoot("packages/app-sdk/src/react/entry/history.ts"),
      },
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
      {
        find: /^@eskais\/app-sdk\/blocks\/react$/,
        replacement: fromRoot("packages/app-sdk/src/react/entry/blocks.ts"),
      },
      { find: /^@eskais\/app-sdk\/react$/, replacement: fromRoot("packages/app-sdk/src/react/index.ts") },
      { find: /^@eskais\/app-sdk\/appearance$/, replacement: fromRoot("packages/app-sdk/src/appearance/light.ts") },
      { find: /^@eskais\/app-sdk\/openapi$/, replacement: fromRoot("packages/app-sdk/src/openapi/index.ts") },
      { find: /^@eskais\/app-sdk\/query$/, replacement: fromRoot("packages/app-sdk/src/query/index.ts") },
    ],
  },
})
