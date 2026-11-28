import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

import { aliases } from "./build/aliases.ts"
import { buildApp } from "./build/prerender.ts"
import { registryData } from "./build/registry-data.ts"

// Perf: most pages use these, so they load as a few files instead of a request per module or icon.
const sharedChunks = [
  { name: "react", test: /node_modules\/(?:react|react-dom|scheduler)\//, priority: 2 },
  { name: "shared", minShareCount: 40, priority: 1 },
]

export default defineConfig({
  base: "/",
  plugins: [registryData(), react(), tailwindcss()],
  resolve: { alias: aliases },
  build: {
    chunkSizeWarningLimit: 1500,
  },
  environments: {
    client: {
      build: {
        outDir: "dist",
        manifest: true,
        rolldownOptions: { output: { codeSplitting: { groups: sharedChunks } } },
      },
    },
    ssr: {
      resolve: { noExternal: true },
      build: { outDir: "dist-server", copyPublicDir: false, rollupOptions: { input: "src/entry-server.tsx" } },
    },
  },
  builder: { buildApp },
})
