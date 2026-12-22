import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"

import { AdoptPattern } from "../../../packages/app-sdk/src/cli/adopt-patterns.ts"

export const here = resolve(import.meta.dirname, "..")
export const root = resolve(here, "..", "..")
export const appsDir = join(here, "apps")
export const workDir = join(here, ".work")

/** What a fixture is: an app written without App SDK and its migration, or an app built on App SDK alone. */
export const AppKind = Object.freeze({ migration: "migration", built: "built" })

// Spec: these are a state's own files; `steps/` and the manifest describe the migration and never ship.
const stateEntries = ["index.html", "src", "test", "server", "public"]

/** Every fixture's manifest (`app.json`), with its folder. */
export function loadApps(only = []) {
  return readdirSync(appsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(appsDir, entry.name, "app.json")))
    .map((entry) => {
      const manifest = JSON.parse(readFileSync(join(appsDir, entry.name, "app.json"), "utf8"))
      const dir = join(appsDir, entry.name)
      return { dir, from: manifest.base === undefined ? dir : join(appsDir, manifest.base), ...manifest }
    })
    .filter((app) => only.length === 0 || only.includes(app.id))
    .map(checkPatterns)
    .map(checkPins)
    .toSorted((a, b) => a.id.localeCompare(b.id))
}

const patterns = new Set(Object.values(AdoptPattern))

// Spec: a step names the patterns `app-sdk adopt` reports for the code it replaces, so the two share one list.
function checkPatterns(app) {
  for (const step of app.steps ?? [])
    for (const pattern of step.patterns ?? [])
      if (!patterns.has(pattern)) throw new Error(`${app.id}/${step.id}: no AdoptPattern named ${pattern}`)
  return app
}

const manifests = [
  join(root, "packages", "app-sdk", "package.json"),
  join(root, "package.json"),
  join(root, "apps", "showcase", "package.json"),
].map((path) => JSON.parse(readFileSync(path, "utf8")))

function repoPin(name) {
  for (const manifest of manifests) {
    if (manifest.name === name) return manifest.version
    const pin = manifest.dependencies?.[name] ?? manifest.devDependencies?.[name]
    if (pin !== undefined) return pin
  }
  return undefined
}

// Spec: a fixture's `package.json` is what the app would install, pinned to the versions the repository installs (and
// `check-dependency-age.mjs` holds to 7 days), so the measured build and the manifest can't drift apart.
function checkPins(app) {
  const own = join(app.dir, "package.json")
  const manifest = JSON.parse(readFileSync(existsSync(own) ? own : join(app.from, "package.json"), "utf8"))
  for (const [name, pin] of Object.entries({ ...manifest.dependencies, ...manifest.devDependencies }))
    if (repoPin(name) !== pin)
      throw new Error(`${app.id}/package.json: ${name}@${pin}, the repository has ${String(repoPin(name))}`)
  return app
}

/**
 * The states a fixture is measured in: `before` and one per migration step, each the one before with the step's
 * overlay on top, or the one state of an app built on App SDK. An app with a `base` starts from that app's files and
 * takes another path from them; its steps feed no costs, since `adopt` names one piece per pattern.
 */
export function statesOf(app) {
  if (app.kind !== AppKind.migration)
    return [{ app: app.id, id: "app", title: app.title, layers: [app.dir], remove: [], patterns: [] }]
  const states = [
    { app: app.id, id: "before", title: "Before: no App SDK", layers: [app.from], remove: [], patterns: [] },
  ]
  for (const step of app.steps) {
    const previous = states.at(-1)
    states.push({
      app: app.id,
      id: step.id,
      title: step.title,
      piece: step.piece,
      doc: step.doc,
      patterns: app.base === undefined ? (step.patterns ?? []) : [],
      layers: [...previous.layers, join(app.dir, "steps", step.id)],
      remove: [...previous.remove, ...(step.remove ?? [])],
    })
  }
  return states
}

// Spec: an app built on App SDK has one state, at the same depth as its folder under `apps/`, so the relative paths
// its stylesheet writes to the registry hold in both.
export const stateDir = (state) => (state.id === "app" ? join(workDir, state.app) : join(workDir, state.app, state.id))

/** Writes a state's files into `.work/<app>/<state>/`: its first layer, every step's overlay on top, and the removals. */
export function materialize(state) {
  const target = stateDir(state)
  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  for (const layer of state.layers)
    for (const entry of stateEntries) {
      const source = join(layer, entry)
      if (existsSync(source)) cpSync(source, join(target, entry), { recursive: true })
    }
  for (const file of state.remove) rmSync(join(target, file), { force: true })
  return target
}

/** Every file under `dir`, relative and with forward slashes. */
export function filesUnder(dir) {
  if (!existsSync(dir)) return []
  const found = []
  const walk = (path) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name)
      if (entry.isDirectory()) walk(full)
      else found.push(relative(dir, full).replaceAll("\\", "/"))
    }
  }
  walk(dir)
  return found.toSorted()
}

export const lineCount = (text) => (text.length === 0 ? 0 : text.split("\n").length - (text.endsWith("\n") ? 1 : 0))

/** What counts as the app's own code: everything under `src/`, and `index.html`, which may hold a script. */
export const ownPaths = ["src", "index.html"]

/** The lines of a state's own code. */
export function ownLines(dir) {
  return ownPaths.reduce((sum, path) => {
    const full = join(dir, path)
    if (isFile(full)) return sum + lineCount(readFileSync(full, "utf8"))
    return sum + filesUnder(full).reduce((inner, file) => inner + lineCount(readFileSync(join(full, file), "utf8")), 0)
  }, 0)
}

export const isFile = (path) => existsSync(path) && statSync(path).isFile()
