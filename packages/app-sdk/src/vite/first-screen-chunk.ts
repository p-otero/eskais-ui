import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import { assumeType } from "../core/assume.ts"

type ViteLogger = { info: (message: string) => void; warn: (message: string) => void }

type ViteChunk = {
  type: "chunk"
  isEntry: boolean
  imports: readonly string[]
  moduleIds: readonly string[]
  fileName: string
}

type ViteOutput = { output: readonly (ViteChunk | { type: "asset" })[] }

type ViteBuild = (config: Record<string, unknown>) => Promise<unknown>

type CodeSplittingGroup = { name: string; priority?: number; test?: unknown }

type CodeSplitting = boolean | { groups?: readonly CodeSplittingGroup[]; [option: string]: unknown }

/** What the plugin reads of Vite's resolved config. */
export type FirstScreenConfig = {
  command: string
  root: string
  mode: string
  configFile: string | undefined
  inlineConfig: { build?: object; [option: string]: unknown }
  build: { ssr: boolean | string; lib: object | false; watch: object | null; rolldownOptions?: { input?: unknown } }
  logger: ViteLogger
}

/** The Vite plugin `firstScreenChunk` returns. */
export type FirstScreenChunkPlugin = {
  name: string
  apply: "build"
  configResolved: (config: FirstScreenConfig) => Promise<void>
  outputOptions: (options: { codeSplitting?: CodeSplitting }) => { codeSplitting: CodeSplitting } | null
  onLog: (level: string, log: { code?: string; id?: string }) => boolean
}

const said = (error: unknown) => (error instanceof Error ? error.message : String(error))
const prefix = "[eskais:first-screen-chunk]"

// Spec: the plugin's own first build runs with the same config, plugin included, and keeps that one plain. A config
// file that bundles this module carries its own copy, so the mark lives on the global object.
const probing = Symbol.for("eskais.firstScreenChunk.probing")

function resolvedVite(from: string): string | undefined {
  try {
    return createRequire(from).resolve("vite")
  } catch {
    return undefined
  }
}

// Spec: the Vite that runs the build is the project's: from its root, beside its config file, or where this package is.
async function projectVite(
  config: FirstScreenConfig,
): Promise<{ build: ViteBuild; rolldownVersion: string | undefined } | string> {
  const places = [
    join(config.root, "package.json"),
    config.configFile,
    join(process.cwd(), "package.json"),
    import.meta.url,
  ]
  const path = places
    .flatMap((place) => (place === undefined ? [] : [resolvedVite(place)]))
    .find((found) => found !== undefined)
  if (path === undefined)
    return "no vite package was found from the project's root, its config file or the working directory"
  const vite: unknown = await import(pathToFileURL(path).href)
  if (typeof vite !== "object" || vite === null || !("build" in vite) || typeof vite.build !== "function")
    return `${path} exports no build()`
  const rolldownVersion =
    "rolldownVersion" in vite && typeof vite.rolldownVersion === "string" ? vite.rolldownVersion : undefined
  // Workaround: Vite's types aren't a dependency of this package; `build` was checked to be a function above.
  return { build: assumeType<ViteBuild>(vite.build), rolldownVersion }
}

const manyEntries = (count: number) => `it groups an app with one entry, and this one has ${String(count)}`

const isChunk = (file: ViteChunk | { type: "asset" }): file is ViteChunk => file.type === "chunk"

function outputsOf(result: unknown): readonly ViteOutput[] {
  const outputs = Array.isArray(result) ? result : [result]
  return outputs.filter(
    (output): output is ViteOutput => typeof output === "object" && output !== null && "output" in output,
  )
}

/** The modules every page load downloads: the entry chunk and the chunks it imports statically. */
export function firstScreenModules(output: ViteOutput): { modules: Set<string>; chunks: number } | string {
  const chunks = output.output.filter(isChunk)
  const entries = chunks.filter((chunk) => chunk.isEntry)
  if (entries.length !== 1) return manyEntries(entries.length)
  const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
  const reached = new Set<string>()
  const queue = [entries[0]!.fileName]
  while (queue.length > 0) {
    const name = queue.pop()!
    if (reached.has(name)) continue
    reached.add(name)
    queue.push(...(byName.get(name)?.imports ?? []))
  }
  const modules = new Set([...reached].flatMap((name) => byName.get(name)?.moduleIds ?? []))
  return { modules, chunks: reached.size }
}

function withGroup(codeSplitting: CodeSplitting | undefined, modules: Set<string>): CodeSplitting {
  const group = { name: "first-screen", priority: 100, test: (id: string) => modules.has(id) }
  const options = typeof codeSplitting === "object" ? codeSplitting : {}
  return { ...options, groups: [...(options.groups ?? []), group] }
}

/**
 * A Vite plugin that ships the modules every page load downloads in one chunk: a first pass finds the entry's chunk
 * and the chunks it imports statically, and the real build groups their modules. Routes and lazy parts keep theirs.
 * Without Rolldown (Vite before 8), with more than one entry, or if the first pass fails, it builds as usual and says why.
 */
export function firstScreenChunk(): FirstScreenChunkPlugin {
  let modules: Set<string> | undefined
  return {
    name: "eskais:first-screen-chunk",
    apply: "build",
    async configResolved(config) {
      modules = undefined
      const input = config.build.rolldownOptions?.input
      const entries = typeof input === "object" && input !== null ? Object.keys(input).length : 1
      if (
        Reflect.get(globalThis, probing) === true ||
        config.command !== "build" ||
        config.build.ssr !== false ||
        config.build.lib !== false ||
        config.build.watch !== null
      )
        return
      const skip = (why: string) => {
        config.logger.warn(`${prefix} builds as usual: ${why}.`)
      }
      if (entries !== 1) {
        skip(manyEntries(entries))
        return
      }
      const vite = await projectVite(config).catch((error: unknown) => said(error))
      if (typeof vite === "string") {
        skip(`Vite couldn't be loaded: ${vite}`)
        return
      }
      if (vite.rolldownVersion === undefined) {
        skip("it needs Vite 8 or later, which bundles with Rolldown")
        return
      }
      const started = performance.now()
      Reflect.set(globalThis, probing, true)
      let result: unknown
      try {
        result = await vite.build({
          ...config.inlineConfig,
          configFile: config.configFile ?? false,
          mode: config.mode,
          logLevel: "silent",
          build: {
            ...config.inlineConfig.build,
            write: false,
            watch: null,
            minify: false,
            cssMinify: false,
            sourcemap: false,
            reportCompressedSize: false,
          },
        })
      } catch (error) {
        skip(`its first pass failed (${said(error)})`)
        return
      } finally {
        Reflect.set(globalThis, probing, false)
      }
      const outputs = outputsOf(result)
      if (outputs.length !== 1) {
        skip(`it groups one output, and this build has ${String(outputs.length)}`)
        return
      }
      const found = firstScreenModules(outputs[0]!)
      if (typeof found === "string") {
        skip(found)
        return
      }
      if (found.chunks === 1) return
      modules = found.modules
      const seconds = ((performance.now() - started) / 1000).toFixed(1)
      config.logger.info(`${prefix} ${String(found.chunks)} first-screen chunks go in one (first pass ${seconds} s).`)
    },
    outputOptions(options) {
      if (modules === undefined || options.codeSplitting === false) return null
      return { ...options, codeSplitting: withGroup(options.codeSplitting, modules) }
    },
    // Spec: a module of the first screen that something imports lazily too is already loaded; Rolldown's warning that
    // the lazy import moves nothing says what the group is for.
    onLog(_level, log) {
      return !(log.code === "INEFFECTIVE_DYNAMIC_IMPORT" && log.id !== undefined && modules?.has(log.id) === true)
    },
  }
}
