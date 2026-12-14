import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, isAbsolute, join, resolve } from "node:path"

import { isRecord, isString } from "../core/guards.ts"

type Paths = { base: string; paths: Readonly<Record<string, unknown>> }

// Spec: a tsconfig is JSON with comments and trailing commas; a string comes first, so `"@/*"` opens no comment.
const commentOrString = /("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//gu
const trailingCommaOrString = /("(?:[^"\\]|\\.)*")|,(?=\s*[}\]])/gu

function readConfig(file: string): Readonly<Record<string, unknown>> {
  const text = readFileSync(file, "utf8")
    .replace(/^\uFEFF/u, "")
    .replaceAll(commentOrString, "$1")
    .replaceAll(trailingCommaOrString, "$1")
  const read: unknown = JSON.parse(text)
  return isRecord(read) ? read : {}
}

function extended(file: string, from: string): string | undefined {
  if (!/^\.{0,2}[\\/]/u.test(from) && !isAbsolute(from)) {
    for (const id of [from, `${from}.json`, `${from}/tsconfig.json`]) {
      try {
        return createRequire(file).resolve(id)
      } catch {
        continue
      }
    }
    return undefined
  }
  const path = resolve(dirname(file), from)
  return [path, `${path}.json`].find((each) => each.endsWith(".json") && existsSync(each))
}

function pathsOf(file: string, visited: ReadonlySet<string> = new Set()): Paths | undefined {
  if (visited.has(file)) return undefined
  const config = readConfig(file)
  const options = isRecord(config.compilerOptions) ? config.compilerOptions : {}
  if (isRecord(options.paths))
    return { base: resolve(dirname(file), isString(options.baseUrl) ? options.baseUrl : "."), paths: options.paths }
  const parents = [config.extends].flat().filter(isString)
  for (const parent of parents.toReversed()) {
    const next = extended(file, parent)
    const found = next === undefined ? undefined : pathsOf(next, new Set([...visited, file]))
    if (found !== undefined) return found
  }
  return undefined
}

function nearestConfig(cwd: string): string | undefined {
  for (let folder = cwd; ; folder = dirname(folder)) {
    const file = ["tsconfig.json", "jsconfig.json"].map((name) => join(folder, name)).find(existsSync)
    if (file !== undefined || dirname(folder) === folder) return file
  }
}

/** What an import stands for under the `paths` of the project's tsconfig: the files to try, the closest pattern's. */
export function aliasesOf(cwd: string): (specifier: string) => string[] {
  const config = nearestConfig(cwd)
  const found = config === undefined ? undefined : pathsOf(config)
  if (found === undefined) return () => []
  const patterns = Object.entries(found.paths)
    .map(([pattern, targets]) => {
      const [prefix = "", suffix] = pattern.split("*")
      return { prefix, suffix, targets: Array.isArray(targets) ? targets.filter(isString) : [] }
    })
    // Spec: TypeScript takes an exact pattern first, then the one with the longest text before its `*`.
    .toSorted(
      (a, b) => Number(a.suffix !== undefined) - Number(b.suffix !== undefined) || b.prefix.length - a.prefix.length,
    )
  return (specifier) => {
    for (const { prefix, suffix, targets } of patterns) {
      if (suffix === undefined) {
        if (specifier === prefix) return targets.map((target) => resolve(found.base, target))
      } else if (
        specifier.length >= prefix.length + suffix.length &&
        specifier.startsWith(prefix) &&
        specifier.endsWith(suffix)
      ) {
        const rest = specifier.slice(prefix.length, specifier.length - suffix.length)
        return targets.map((target) =>
          resolve(
            found.base,
            target.replace("*", () => rest),
          ),
        )
      }
    }
    return []
  }
}
