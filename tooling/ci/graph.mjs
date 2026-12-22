import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, posix, resolve } from "node:path"

const root = resolve(import.meta.dirname, "..", "..")

const sourcePattern = /\.(?:[cm]?[jt]sx?|css)$/
const resolvable = [
  "",
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".jsx",
  ".mts",
  ".json",
  ".css",
  "/index.ts",
  "/index.tsx",
  "/index.js",
  "/index.mjs",
]

const aliasesOfTsconfigViteAndVitest = [
  [/^@\/components\/ui\/(.*)$/, "registry/ui/$1"],
  [/^@\/components\/ui$/, "registry/ui"],
  [/^@\/lib\/(.*)$/, "registry/lib/$1"],
  [/^@\/components\/(.*)$/, "registry/blocks/$1"],
  [/^@eskais\/app-sdk$/, "packages/app-sdk/src/index.ts"],
  [/^@eskais\/app-sdk\/react$/, "packages/app-sdk/src/react/index.ts"],
  [/^@eskais\/app-sdk\/next$/, "packages/app-sdk/src/next/index.ts"],
  [/^@eskais\/app-sdk\/next\/server$/, "packages/app-sdk/src/next/server/index.ts"],
  [/^@eskais\/app-sdk\/files$/, "packages/app-sdk/src/entry/files.ts"],
  [/^@eskais\/app-sdk\/files\/react$/, "packages/app-sdk/src/react/entry/files.ts"],
  [/^@eskais\/app-sdk\/live$/, "packages/app-sdk/src/entry/live.ts"],
  [/^@eskais\/app-sdk\/live\/react$/, "packages/app-sdk/src/react/entry/live.ts"],
  [/^@eskais\/app-sdk\/history$/, "packages/app-sdk/src/entry/history.ts"],
  [/^@eskais\/app-sdk\/history\/react$/, "packages/app-sdk/src/react/entry/history.ts"],
  [/^@eskais\/app-sdk\/features$/, "packages/app-sdk/src/entry/features.ts"],
  [/^@eskais\/app-sdk\/features\/react$/, "packages/app-sdk/src/react/entry/features.ts"],
  [/^@eskais\/app-sdk\/settings$/, "packages/app-sdk/src/entry/settings.ts"],
  [/^@eskais\/app-sdk\/i18n$/, "packages/app-sdk/src/entry/i18n.ts"],
  [/^@eskais\/app-sdk\/spring$/, "packages/app-sdk/src/entry/spring.ts"],
  [/^@eskais\/app-sdk\/settings\/react$/, "packages/app-sdk/src/react/entry/settings.ts"],
  [/^@eskais\/app-sdk\/auth$/, "packages/app-sdk/src/entry/auth.ts"],
  [/^@eskais\/app-sdk\/auth\/react$/, "packages/app-sdk/src/react/entry/auth.ts"],
  [/^@eskais\/app-sdk\/blocks$/, "packages/app-sdk/src/entry/blocks.ts"],
  [/^@eskais\/app-sdk\/blocks\/react$/, "packages/app-sdk/src/react/entry/blocks.ts"],
]

const staticPatterns = [
  /\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"'\n]+)["']/g,
  /\bexport\s+(?:type\s+)?[\w*{}\s,$]+?\s+from\s+["']([^"'\n]+)["']/g,
  /\bnew\s+URL\(\s*["'](\.{1,2}\/[^"'\n]+)["']\s*,\s*import\.meta\.url\s*\)/g,
  /@import\s+(?:url\()?["']([^"'\n]+)["']/g,
]
const dynamicPattern = /\bimport\(\s*["']([^"'\n]+)["']\s*\)/g
const globPattern = /import\.meta\.glob(?:<[^>]*>)?\(\s*(\[[^\]]*\]|["'][^"']+["'])/g

function reachable(entries, edges) {
  const seen = new Set()
  const stack = [...entries]
  while (stack.length > 0) {
    const file = stack.pop()
    if (seen.has(file)) continue
    seen.add(file)
    for (const next of edges.get(file) ?? []) stack.push(next)
  }
  return seen
}

function typescriptSourcesOf(javascriptPath) {
  const stem = javascriptPath.replace(/\.m?js$/, "")
  return [javascriptPath.replace(/\.(m?)js$/, ".$1ts"), `${stem}.tsx`]
}

function globToRegExp(glob) {
  let pattern = ""
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index]
    if (char === "*" && glob[index + 1] === "*") {
      pattern += ".*"
      index += glob[index + 2] === "/" ? 2 : 1
    } else if (char === "*") pattern += "[^/]*"
    else if (char === "{") pattern += "(?:"
    else if (char === "}") pattern += ")"
    else if (char === "," && pattern.includes("(?:")) pattern += "|"
    else pattern += char.replace(/[.+?^$()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`^${pattern}$`)
}

/** Every file git tracks or would track, relative to the repository and with forward slashes. */
function listFiles() {
  const output = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
  return output.split("\n").filter((file) => file && existsSync(resolve(root, file)))
}

/**
 * The repository's import graph: each source file and the files it imports, statically or with `import()`,
 * `new URL(…, import.meta.url)`, `import.meta.glob` or CSS `@import`. A package import is a `pkg:<name>` node.
 */
function buildGraph({ files = listFiles(), read = (file) => readFileSync(resolve(root, file), "utf8") } = {}) {
  const known = new Set(files)
  const imports = new Map()
  const staticImports = new Map()

  const resolveFile = (from, specifier) => {
    const bare = specifier.replace(/[?#].*$/, "")
    let target
    if (bare.startsWith(".")) target = posix.join(dirname(from), bare)
    else {
      const alias = aliasesOfTsconfigViteAndVitest.find(([pattern]) => pattern.test(bare))
      if (!alias) {
        if (bare.startsWith("node:") || bare.startsWith("bun:") || /^[a-z]+:\/\//.test(bare)) return undefined
        const [scopeOrName, name] = bare.split("/")
        return `pkg:${scopeOrName.startsWith("@") ? `${scopeOrName}/${name}` : scopeOrName}`
      }
      target = bare.replace(alias[0], alias[1])
    }
    for (const extension of resolvable) {
      if (known.has(target + extension)) return target + extension
    }
    return typescriptSourcesOf(target).find((source) => known.has(source))
  }

  for (const file of files) {
    if (!sourcePattern.test(file) || file.includes("node_modules/") || file.startsWith("public/r/")) continue
    const source = read(file)
    const targets = new Set()
    for (const pattern of staticPatterns) {
      for (const match of source.matchAll(pattern)) {
        const target = resolveFile(file, match[1])
        if (target) targets.add(target)
      }
    }
    staticImports.set(file, new Set(targets))
    for (const match of source.matchAll(dynamicPattern)) {
      const target = resolveFile(file, match[1])
      if (target) targets.add(target)
    }
    for (const match of source.matchAll(globPattern)) {
      const globs = [...match[1].matchAll(/["']([^"']+)["']/g)].map((entry) => entry[1])
      for (const glob of globs) {
        const absolute = glob.startsWith(".") ? posix.join(dirname(file), glob) : glob.replace(/^\//, "")
        const matcher = globToRegExp(absolute)
        for (const candidate of files) if (matcher.test(candidate)) targets.add(candidate)
      }
    }
    imports.set(file, targets)
  }

  const importers = new Map()
  for (const [file, targets] of imports) {
    for (const target of targets) {
      if (!importers.has(target)) importers.set(target, new Set())
      importers.get(target).add(file)
    }
  }

  return {
    files,
    imports,
    resolveFile,
    /**
     * The files `entries` import, directly or through others, with the entries themselves. `{ lazy: false }` leaves
     * out what they load with `import()`, for a module that only loads one of its lazy parts at a time.
     */
    closure: (entries, { lazy = true } = {}) => reachable(entries, lazy ? imports : staticImports),
    /** The files that import `entries`, directly or through others, with the entries themselves. */
    dependents: (entries) => reachable(entries, importers),
  }
}

export { buildGraph, globToRegExp, listFiles, root }
