import type { MockupProject } from "./project"
import type { RegistryCache } from "./registry"

export type TypeCheck = { ok: boolean; output: string; checker: string }

/** What the runtime does for the CLI: Bun in the copied source, Rolldown and the project's TypeScript on Node. */
export type Engine = {
  /** How a person runs the CLI. */
  command: string
  bundle(project: MockupProject, entry: string, cache: RegistryCache[]): Promise<{ js: string; files: string[] }>
  typecheck(project: MockupProject, mockup: string, config: string, files: string[]): Promise<TypeCheck>
  /** Runs a module of the mockup's folder in its own process and returns what it printed. */
  run(project: MockupProject, module: string, env: Record<string, string>): Promise<string>
  /** Imports a module of the mockup's folder. */
  load(project: MockupProject, module: string): Promise<Record<string, unknown>>
}

let current: Engine | undefined

export function setEngine(runtime: Engine) {
  current = runtime
}

export function engine(): Engine {
  if (current === undefined) throw new Error("no engine: cli.ts sets one before it runs a command")
  return current
}
