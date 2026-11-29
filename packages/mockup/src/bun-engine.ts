import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import type { Engine } from "./engine"
import { bareName, EnvironmentError, installedAbove, locatePackage, type MockupProject } from "./project"
import { cachedFile, missingCachedFile, type RegistryCache } from "./registry"

const remoteImports: MockupBuildPlugin = {
  name: "mockup-remote-imports",
  setup(build) {
    build.onResolve({ filter: /^(?:https?:)?\/\// }, (args) => ({
      errors: [{ message: `a mockup cannot import ${args.path}: the page loads nothing from the network` }],
    }))
  },
}

function cachedImports(cache: RegistryCache[]): MockupBuildPlugin {
  return {
    name: "mockup-cached-imports",
    setup(build) {
      build.onResolve({ filter: /^@registry\// }, (args) => {
        const file = cachedFile(cache, args.path)
        return file === undefined ? { errors: [{ message: missingCachedFile(args.path) }] } : { path: file }
      })
    },
  }
}

function workspacePackages(project: MockupProject): MockupBuildPlugin {
  return {
    name: "mockup-workspace-packages",
    setup(build) {
      build.onResolve({ filter: /^[^./#]/ }, (args) => {
        if (args.path.startsWith("@registry/")) return undefined
        if (project.pathPrefixes.some((prefix) => args.path.startsWith(prefix))) return undefined
        const name = bareName(args.path)
        const from = args.resolveDir ?? (args.importer === undefined ? undefined : dirname(args.importer))
        if (name === null || from === undefined || installedAbove(from, name)) return undefined
        const located = locatePackage(project.resolution, name)
        if (located === null) return undefined
        try {
          return { path: Bun.resolveSync(args.path, located.from) }
        } catch {
          return undefined
        }
      })
    },
  }
}

async function bundle(
  project: MockupProject,
  entry: string,
  outdir: string,
  cache: RegistryCache[],
): Promise<{ js: string; map: string | null }> {
  const result = await Bun.build({
    throw: false,
    entrypoints: [entry],
    outdir,
    target: "browser",
    format: "esm",
    minify: true,
    sourcemap: "external",
    define: { "process.env.NODE_ENV": '"production"' },
    loader: {
      ".png": "dataurl",
      ".jpg": "dataurl",
      ".jpeg": "dataurl",
      ".gif": "dataurl",
      ".svg": "dataurl",
      ".webp": "dataurl",
      ".avif": "dataurl",
    },
    plugins: [remoteImports, ...(cache.length === 0 ? [] : [cachedImports(cache)]), workspacePackages(project)],
  })
  if (!result.success) {
    const logs = result.logs.map((log) => `${log.level}: ${log.message}`).join("\n")
    throw new EnvironmentError(`the mockup bundle failed:\n${logs}`)
  }
  const js = result.outputs.find((output) => output.kind === "entry-point")
  const map = result.outputs.find((output) => output.kind === "sourcemap")
  if (js === undefined) throw new EnvironmentError("the mockup bundle produced no JavaScript")
  return {
    js: readFileSync(js.path, "utf8"),
    map: map === undefined ? null : readFileSync(map.path, "utf8"),
  }
}

function bundledFiles(map: string | null, mapDir: string): string[] {
  if (map === null) return []
  const parsed = JSON.parse(map) as { sources?: string[] }
  return (parsed.sources ?? [])
    .map((source) => resolve(mapDir, source))
    .filter((source) => !source.includes("\0") && existsSync(source) && statSync(source).isFile())
}

async function bundlePage(project: MockupProject, entry: string, cache: RegistryCache[]) {
  const outdir = mkdtempSync(join(tmpdir(), "eskais-mockup-"))
  try {
    const built = await bundle(project, entry, outdir, cache)
    return { js: built.js, files: bundledFiles(built.map, outdir) }
  } finally {
    rmSync(outdir, { recursive: true, force: true })
  }
}

export const bunEngine: Engine = {
  command: "bun .agents/tools/eskais-mockup/cli.ts",
  bundle: bundlePage,
  typecheck: async (project, _mockup, config, files) => {
    const result = spawnSync(process.execPath, ["check", "-p", config, "--no-pretty", ...files], {
      cwd: project.root,
      encoding: "utf8",
    })
    return { ok: result.status === 0, output: `${result.stdout ?? ""}${result.stderr ?? ""}`, checker: "bun check" }
  },
  run: async (_project, module, env) => {
    const result = spawnSync(process.execPath, [basename(module)], {
      cwd: dirname(module),
      encoding: "utf8",
      env: { ...process.env, ...env },
    })
    return `${result.stdout ?? ""}${result.stderr ?? ""}`
  },
  load: async (_project, module) => (await import(pathToFileURL(module).href)) as Record<string, unknown>,
}
