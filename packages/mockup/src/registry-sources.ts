import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { EnvironmentError, type MockupProject, type RegistryConfig } from "./project"

export type RegistryItemFile = {
  path: string
  type?: string
  content?: string
}

export type RegistryItem = {
  name: string
  type?: string
  description?: string
  dependencies?: string[]
  registryDependencies?: string[]
  files?: RegistryItemFile[]
  cssVars?: Record<string, Record<string, string>>
  css?: Record<string, unknown>
}

export type RegistryIndex = {
  items: RegistryItem[]
}

/** A registry without an index (index is null, and indexError says why) still serves its items by name. */
export type RegistrySource = {
  key: string
  config: RegistryConfig
  ref: string
  dir: string
  index: RegistryIndex | null
  indexError: string | null
}

export type FoundItem = { item: RegistryItem; source: RegistrySource; address: string }

export const SHADCN = "@shadcn"

const FETCH_TIMEOUT = 20_000
const URL_PREFIX = /^https?:\/\//

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function parseDocument(text: string, label: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new EnvironmentError(`${label} is not JSON: ${message}`)
  }
}

function asItem(value: unknown, label: string): RegistryItem {
  if (!isRecord(value) || typeof value["name"] !== "string") {
    throw new EnvironmentError(`${label} does not describe a registry item`)
  }
  return value as RegistryItem
}

function asIndex(value: unknown, label: string): RegistryIndex {
  if (!isRecord(value) || !Array.isArray(value["items"])) {
    throw new EnvironmentError(`${label} does not describe a registry index`)
  }
  return { items: value["items"].map((item) => asItem(item, label)) }
}

function registryRef(template: string): string {
  const commit = /\/([0-9a-f]{40})\//.exec(template)?.[1]
  return commit ?? createHash("sha1").update(template).digest("hex").slice(0, 12)
}

// Spec: shadcn reads ${NAME} in a registry's url, params and headers from the environment.
function expandEnvironment(text: string, key: string): string {
  return text.replaceAll(/\$\{(\w+)\}/g, (_match: string, name: string) => {
    const value = process.env[name]
    if (value === undefined) {
      throw new EnvironmentError(`the ${key} registry needs the environment variable ${name}, which is not set`)
    }
    return value
  })
}

function requestUrl(config: RegistryConfig, key: string, name: string): string {
  const href = expandEnvironment(config.url.replaceAll("{name}", name), key)
  const params = Object.entries(config.params)
  if (params.length === 0) return href
  const url = new URL(href)
  for (const [param, value] of params) url.searchParams.set(param, expandEnvironment(value, key))
  return url.href
}

// Security: messages show the configured url, never the expanded one, which may carry a token.
async function readRegistryText(
  project: MockupProject,
  config: RegistryConfig,
  key: string,
  name: string,
): Promise<string> {
  const shown = config.url.replaceAll("{name}", name)
  const href = requestUrl(config, key, name)
  if (URL_PREFIX.test(href)) {
    const headers = Object.fromEntries(
      Object.entries(config.headers).map(([header, value]) => [header, expandEnvironment(value, key)]),
    )
    let response: Response
    try {
      response = await fetch(href, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT) })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new EnvironmentError(
        `could not reach the registry at ${shown} (${message}); the cache under .mockups/.registry is reused when this succeeds once`,
      )
    }
    if (!response.ok) throw new EnvironmentError(`the registry at ${shown} answered ${response.status}`)
    return await response.text()
  }
  const path = href.startsWith("file:") ? fileURLToPath(href) : isAbsolute(href) ? href : resolve(project.root, href)
  if (!existsSync(path)) throw new EnvironmentError(`the registry file ${path} does not exist`)
  return readFileSync(path, "utf8")
}

async function cachedText(
  project: MockupProject,
  source: Pick<RegistrySource, "config" | "key">,
  name: string,
  path: string,
): Promise<string> {
  if (existsSync(path)) return readFileSync(path, "utf8")
  const text = await readRegistryText(project, source.config, source.key, name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  return text
}

function cacheDirectory(project: MockupProject, config: RegistryConfig): { ref: string; dir: string } {
  const params = Object.entries(config.params).map(([name, value]) => `${name}=${value}`)
  const ref = registryRef([config.url, ...params].join("&"))
  return { ref, dir: join(project.root, ".mockups", ".registry", ref) }
}

async function loadSource(project: MockupProject, key: string, config: RegistryConfig): Promise<RegistrySource> {
  if (!config.url.includes("{name}")) {
    throw new EnvironmentError(`the ${key} registry URL needs a {name} placeholder: ${config.url}`)
  }
  const { ref, dir } = cacheDirectory(project, config)
  const path = join(dir, "registry.json")
  try {
    const text = await cachedText(project, { key, config }, "registry", path)
    return { key, config, ref, dir, index: asIndex(parseDocument(text, path), path), indexError: null }
  } catch (error) {
    if (!(error instanceof EnvironmentError)) throw error
    return { key, config, ref, dir, index: null, indexError: error.message }
  }
}

function shadcnConfig(project: MockupProject): RegistryConfig {
  const base = (process.env["REGISTRY_URL"] ?? "https://ui.shadcn.com/r").replace(/\/$/, "")
  const style = project.style === null || project.style === "new-york" ? "new-york-v4" : project.style
  return { url: `${base}/styles/${style}/{name}.json`, params: {}, headers: {} }
}

export class RegistrySources {
  readonly #project: MockupProject
  readonly #loaded = new Map<string, Promise<RegistrySource>>()
  readonly #items = new Map<string, RegistryItem>()

  constructor(project: MockupProject) {
    this.#project = project
  }

  /** The namespaces of components.json, or shadcn's own registry in a project that configures none. */
  get configured(): string[] {
    const keys = Object.keys(this.#project.registries)
    return keys.length === 0 ? [SHADCN] : keys
  }

  has(key: string): boolean {
    return key === SHADCN || Object.hasOwn(this.#project.registries, key)
  }

  load(key: string): Promise<RegistrySource> {
    const loaded = this.#loaded.get(key)
    if (loaded !== undefined) return loaded
    const config = this.#project.registries[key] ?? shadcnConfig(this.#project)
    const source = loadSource(this.#project, key, config)
    this.#loaded.set(key, source)
    return source
  }

  /** An item by its shadcn address, for a mockup's import: "badge", "@magicui/marquee" or a URL. */
  async find(address: string): Promise<FoundItem> {
    if (URL_PREFIX.test(address)) return this.#fromUrl(address)
    const { namespace, name } = splitAddress(address)
    if (namespace !== null) {
      if (this.has(namespace)) return this.#fromNamespace(namespace, name)
      throw new EnvironmentError(
        `components.json has no ${namespace} registry; add it under "registries", or run npx shadcn@latest registry add ${namespace}`,
      )
    }
    return this.#search([...new Set([...this.configured, SHADCN])], name)
  }

  /** A registryDependency, as shadcn reads it: a bare name is shadcn/ui's. */
  async findDependency(address: string, from: RegistrySource): Promise<FoundItem> {
    const { namespace, name } = splitAddress(address)
    if (URL_PREFIX.test(address) || (namespace !== null && this.has(namespace))) return this.find(address)
    const configured = [from.key, ...this.configured].filter((key) => this.has(key))
    const order = namespace === null ? [SHADCN, ...configured] : [...configured, SHADCN]
    return this.#search([...new Set(order)], name)
  }

  async #search(keys: string[], name: string): Promise<FoundItem> {
    const known: string[] = []
    const failures: string[] = []
    for (const key of keys) {
      // oxlint-disable-next-line no-await-in-loop -- the next registry is only asked when this one lacks the item
      const source = await this.load(key)
      if (source.index !== null) {
        if (source.index.items.some((item) => item.name === name)) return this.#fromSource(source, name)
        known.push(...source.index.items.map((item) => item.name))
        continue
      }
      try {
        // oxlint-disable-next-line no-await-in-loop -- as above
        return await this.#fromSource(source, name)
      } catch (error) {
        if (!(error instanceof EnvironmentError)) throw error
        failures.push(error.message)
      }
    }
    const names = known.toSorted()
    const listed =
      names.length === 0 ? "" : `; available: ${names.slice(0, 12).join(", ")}${names.length > 12 ? ", …" : ""}`
    throw new EnvironmentError([`no configured registry has the item "${name}"${listed}`, ...failures].join("\n"))
  }

  async #fromNamespace(key: string, name: string): Promise<FoundItem> {
    return this.#fromSource(await this.load(key), name)
  }

  async #fromSource(source: RegistrySource, name: string): Promise<FoundItem> {
    const address = `${source.key}/${name}`
    const known = this.#items.get(address)
    if (known !== undefined) return { item: known, source, address }
    const path = join(source.dir, "items", `${name}.json`)
    const item = asItem(parseDocument(await cachedText(this.#project, source, name, path), path), path)
    if (item.name !== name) throw new EnvironmentError(`${path} describes the item "${item.name}", not "${name}"`)
    this.#items.set(address, item)
    return { item, source, address }
  }

  async #fromUrl(url: string): Promise<FoundItem> {
    const config: RegistryConfig = { url, params: {}, headers: {} }
    const { ref, dir } = cacheDirectory(this.#project, config)
    const source: RegistrySource = { key: url, config, ref, dir, index: null, indexError: null }
    const path = join(dir, "item.json")
    const item = asItem(parseDocument(await cachedText(this.#project, source, "", path), path), path)
    return { item, source, address: url }
  }
}

export function splitAddress(address: string): { namespace: string | null; name: string } {
  const match = /^(@[^/]+)\/(.+)$/.exec(address)
  return match === null ? { namespace: null, name: address } : { namespace: match[1] ?? null, name: match[2] ?? "" }
}
