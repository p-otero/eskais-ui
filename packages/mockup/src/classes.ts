import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { packageStylesheet, workspaceModule, workspaceStylesheet } from "./build"
import { bareName, displayPath, EnvironmentError, type MockupProject } from "./project"

type DesignSystem = {
  candidatesToCss(classes: string[]): (string | null)[]
  parseCandidate(candidate: string): readonly unknown[]
  getClassList(): (string | [string, unknown])[]
  getVariants(): { name: string; values: string[]; isArbitrary: boolean }[]
}

type LoadDesignSystem = (
  css: string,
  options: {
    base: string
    loadStylesheet(id: string, base: string): Promise<{ path: string; base: string; content: string }>
    loadModule(id: string, base: string): Promise<{ path: string; base: string; module: unknown }>
  },
) => Promise<DesignSystem>

export type ClassString = { text: string; offset: number; openStart: boolean; openEnd: boolean; list: number }

export type UnknownClass = { file: string; line: number; column: number; className: string; suggestion: string | null }

export type ClassesOutcome = { unknown: UnknownClass[]; files: number; classes: number }

const LOAD_DESIGN_SYSTEM = "__unstable__loadDesignSystem"
const CLASS_FUNCTIONS = new Set(["cn", "cx", "clsx", "cva", "tv", "twMerge", "twJoin", "classNames", "cnState"])
const CLASS_WORD = String.raw`[\w$]*(?:className|ClassName|classNames|Classes|classes)`
const CLASS_ATTRIBUTE = new RegExp(String.raw`(?:^|[\s{(,])(?:class|${CLASS_WORD})\s*=\s*$`)
const CLASS_DECLARATION = new RegExp(String.raw`(?:const|let|var)\s+${CLASS_WORD}\s*(?::[^=]+)?=\s*$`)
const CLASS_KEY = new RegExp(String.raw`[\s{,]["']?${CLASS_WORD}["']?\s*:\s*$`)
const REGEX_AFTER = new Set(["", "(", ",", "=", ":", "[", "!", "&", "|", "?", "{", ";", "+", "-", "*", "%", "~", "^"])
const SOURCE = /\.(?:tsx|ts|jsx|js|mjs|cjs|mdx|html|vue|svelte|astro)$/
const SKIPPED = new Set(["node_modules", "dist", "build", "coverage", ".next", ".mockups", "public"])
const MARKERS = new Set(["group", "peer", "dark", "light"])
const SHORTHAND_AXES: Record<string, [string, string]> = {
  p: ["px", "py"],
  m: ["mx", "my"],
  inset: ["inset-x", "inset-y"],
  "scroll-p": ["scroll-px", "scroll-py"],
  "scroll-m": ["scroll-mx", "scroll-my"],
}

type Frame = { close: string; classy: boolean; template: boolean; start: number; interpolation: boolean; list: number }

function classyBefore(source: string, at: number): boolean {
  const before = source.slice(Math.max(0, at - 160), at)
  return CLASS_ATTRIBUTE.test(before) || CLASS_DECLARATION.test(before) || CLASS_KEY.test(before)
}

function compared(source: string, start: number, end: number): boolean {
  const before = source.slice(Math.max(0, start - 8), start)
  const after = source.slice(end + 1, end + 9)
  return /(?:[=!]==?|\bcase)\s*$/.test(before) || /^\s*[=!]==?/.test(after)
}

function identifierBefore(source: string, at: number): string {
  return /([\w$]+)\s*(?:<[^()]*>)?\s*$/.exec(source.slice(Math.max(0, at - 80), at))?.[1] ?? ""
}

function skipRegex(source: string, from: number): number {
  let index = from + 1
  let inClass = false
  while (index < source.length && source[index] !== "\n") {
    const char = source[index]
    if (char === "\\") index += 1
    else if (char === "[") inClass = true
    else if (char === "]") inClass = false
    else if (char === "/" && !inClass) return index + 1
    index += 1
  }
  return from + 1
}

function skipString(source: string, from: number, quote: string): number {
  let index = from + 1
  while (index < source.length) {
    const char = source[index]
    if (char === "\\") index += 2
    else if (char === quote) return index
    else if (char === "\n") return index
    else index += 1
  }
  return index
}

/** The strings of a source file that hold classes: a class attribute, a cn()/cva() argument, a variable or key named for classes. */
export function classStrings(source: string): ClassString[] {
  const found: ClassString[] = []
  const stack: Frame[] = [{ close: "", classy: false, template: false, start: 0, interpolation: false, list: 0 }]
  let previous = ""
  let index = 0
  while (index < source.length) {
    const frame = stack.at(-1)!
    const char = source[index]!
    if (frame.template) {
      if (char === "\\") index += 2
      else if (char === "`" || (char === "$" && source[index + 1] === "{")) {
        const quasi = source.slice(frame.start, index)
        const closing = char === "`"
        if (frame.classy) {
          found.push({
            text: quasi,
            offset: frame.start,
            openStart: source[frame.start - 1] === "}",
            openEnd: !closing,
            list: frame.list,
          })
        }
        if (closing) {
          stack.pop()
          previous = "`"
          index += 1
        } else {
          stack.push({ close: "}", classy: frame.classy, template: false, start: 0, interpolation: true, list: 0 })
          index += 2
        }
      } else index += 1
      continue
    }
    if (char === "/" && source[index + 1] === "/") {
      const end = source.indexOf("\n", index)
      index = end === -1 ? source.length : end
      continue
    }
    if (char === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2)
      index = end === -1 ? source.length : end + 2
      continue
    }
    if (char === '"' || char === "'") {
      const end = skipString(source, index, char)
      if ((frame.classy || classyBefore(source, index)) && !compared(source, index, end)) {
        found.push({
          text: source.slice(index + 1, end),
          offset: index + 1,
          openStart: false,
          openEnd: false,
          list: index,
        })
      }
      index = end + 1
      previous = char
      continue
    }
    if (char === "`") {
      stack.push({
        close: "`",
        classy: frame.classy || classyBefore(source, index),
        template: true,
        start: index + 1,
        interpolation: false,
        list: index,
      })
      index += 1
      continue
    }
    if (char === "/" && source[index - 1] !== "<" && source[index + 1] !== ">" && REGEX_AFTER.has(previous)) {
      index = skipRegex(source, index)
      previous = "/"
      continue
    }
    if (char === "(") {
      const classy = frame.classy || CLASS_FUNCTIONS.has(identifierBefore(source, index))
      stack.push({ close: ")", classy, template: false, start: 0, interpolation: false, list: 0 })
    } else if (char === "{" || char === "[") {
      const classy = frame.classy || classyBefore(source, index)
      stack.push({ close: char === "{" ? "}" : "]", classy, template: false, start: 0, interpolation: false, list: 0 })
    } else if ((char === ")" || char === "}" || char === "]") && stack.length > 1 && frame.close === char) {
      stack.pop()
      const outer = stack.at(-1)!
      if (frame.interpolation && outer.template) outer.start = index + 1
    }
    if (!/\s/.test(char)) previous = /[\w$]/.test(char) ? "a" : char
    index += 1
  }
  return found
}

function lineStarts(source: string): number[] {
  const starts = [0]
  for (let index = 0; index < source.length; index++) if (source[index] === "\n") starts.push(index + 1)
  return starts
}

function position(starts: number[], offset: number): { line: number; column: number } {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if (starts[middle]! <= offset) low = middle
    else high = middle - 1
  }
  return { line: low + 1, column: offset - starts[low]! + 1 }
}

function walk(path: string, found: string[]) {
  if (!existsSync(path)) throw new EnvironmentError(`${path} does not exist`)
  if (!statSync(path).isDirectory()) {
    found.push(path)
    return
  }
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || SKIPPED.has(entry.name)) continue
    const child = join(path, entry.name)
    if (entry.isDirectory()) walk(child, found)
    else if (SOURCE.test(entry.name) && !entry.name.endsWith(".d.ts")) found.push(child)
  }
}

function packageAbove(base: string, name: string): string | null {
  let current = resolve(base)
  for (;;) {
    const dir = join(current, "node_modules", name)
    if (existsSync(join(dir, "package.json"))) return dir
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function stylesheetFile(project: MockupProject, id: string, base: string): string {
  const name = bareName(id)
  let file: string | undefined
  if (name === null) {
    const path = resolve(base, id)
    file = existsSync(path) || path.endsWith(".css") ? path : `${path}.css`
  } else {
    const dir = (name === "tailwindcss" ? project.runtime.tailwindPackage : null) ?? packageAbove(base, name)
    file = dir === null ? workspaceStylesheet(project, id, base) : packageStylesheet(dir, id, name)
  }
  if (file === undefined || !existsSync(file))
    throw new EnvironmentError(`@import "${id}" doesn't resolve from ${base}`)
  return file
}

function moduleFile(project: MockupProject, id: string, base: string): string {
  try {
    return createRequire(join(base, "noop.js")).resolve(id)
  } catch {
    const file = workspaceModule(project, id, base)
    if (file === undefined) throw new EnvironmentError(`@plugin or @config "${id}" doesn't resolve from ${base}`)
    return file
  }
}

async function loadDesignSystem(project: MockupProject): Promise<DesignSystem> {
  const dir = project.runtime.tailwindPackage
  if (dir === null) throw new EnvironmentError("tailwindcss doesn't resolve from the project; pass --tailwind <dir>")
  const entry = createRequire(join(dir, "package.json")).resolve("tailwindcss")
  const module = (await import(pathToFileURL(entry).href)) as Partial<Record<string, LoadDesignSystem>> & {
    default?: Partial<Record<string, LoadDesignSystem>>
  }
  const load = module[LOAD_DESIGN_SYSTEM] ?? module.default?.[LOAD_DESIGN_SYSTEM]
  if (load === undefined) {
    throw new EnvironmentError(
      `tailwindcss ${project.runtime.tailwindVersion} has no design system API: classes needs Tailwind 4`,
    )
  }
  return load(readFileSync(project.css, "utf8"), {
    base: dirname(project.css),
    async loadStylesheet(id, base) {
      const file = stylesheetFile(project, id, base)
      return { path: file, base: dirname(file), content: readFileSync(file, "utf8") }
    },
    async loadModule(id, base) {
      const file = moduleFile(project, id, base)
      const loaded = (await import(pathToFileURL(file).href)) as { default?: unknown }
      return { path: file, base: dirname(file), module: loaded.default ?? loaded }
    },
  })
}

function plainCssClasses(files: string[]): Set<string> {
  const classes = new Set<string>()
  for (const file of files) {
    const css = readFileSync(file, "utf8").replaceAll(/\/\*[\s\S]*?\*\/|url\([^)]*\)|"[^"]*"|'[^']*'/g, "")
    for (const [, name] of css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) if (name !== undefined) classes.add(name)
  }
  return classes
}

function cssFiles(path: string, found: string[]) {
  if (!statSync(path).isDirectory()) {
    if (path.endsWith(".css")) found.push(path)
    return
  }
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || SKIPPED.has(entry.name)) continue
    cssFiles(join(path, entry.name), found)
  }
}

function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return row[b.length]!
}

function splitVariants(className: string): { prefix: string; utility: string } {
  let depth = 0
  let cut = 0
  for (let index = 0; index < className.length; index++) {
    const char = className[index]
    if (char === "[" || char === "(") depth++
    else if (char === "]" || char === ")") depth--
    else if (char === ":" && depth === 0) cut = index + 1
  }
  return { prefix: className.slice(0, cut), utility: className.slice(cut) }
}

function nearest(word: string, names: string[]): string | null {
  let best: string | null = null
  let bestDistance = 3
  for (const name of names) {
    if (name[0] !== word[0] || name === word) continue
    const score = distance(word, name, 2)
    if (score < bestDistance) {
      best = name
      bestDistance = score
    }
  }
  return best
}

function variantSuggestion(system: DesignSystem, prefix: string, utility: string): string | null {
  const variants = prefix.split(":").slice(0, -1)
  const known = system.getVariants().map(({ name }) => name)
  const fixed = variants.map((variant) =>
    system.candidatesToCss([`${variant}:${utility}`])[0] === null ? (nearest(variant, known) ?? variant) : variant,
  )
  const suggestion = `${fixed.join(":")}:${utility}`
  return suggestion === `${prefix}${utility}` ? null : suggestion
}

function suggest(system: DesignSystem, names: () => string[], className: string): string | null {
  const { prefix, utility } = splitVariants(className)
  if (prefix !== "" && system.candidatesToCss([utility])[0] !== null) return variantSuggestion(system, prefix, utility)
  const important = utility.endsWith("!") ? "!" : ""
  const base = utility.replace(/!$/, "")
  for (const [root, [x, y]] of Object.entries(SHORTHAND_AXES)) {
    if (!base.startsWith(`${root}-`)) continue
    const value = base.slice(root.length + 1)
    const both = [`${x}-${value}`, `${y}-${value}`]
    if (system.candidatesToCss(both).every((css) => css !== null)) {
      return both.map((part) => `${prefix}${part}${important}`).join(" ")
    }
  }
  const bare = base.replace(/^[!-]/, "")
  const best = nearest(bare, names())
  return best === null ? null : `${prefix}${base.replace(bare, best)}${important}`
}

function tokens(found: ClassString): { className: string; offset: number }[] {
  const parts = [...found.text.matchAll(/\S+/g)].map((match) => ({
    className: match[0],
    offset: found.offset + match.index,
  }))
  if (found.openStart && parts[0]?.offset === found.offset) parts.shift()
  if (found.openEnd && parts.at(-1) !== undefined && !/\s$/.test(found.text)) parts.pop()
  return parts.filter(({ className }) => !/[${}<>"'`]/.test(className))
}

function isMarker(className: string, plain: Set<string>, allow: Set<string>): boolean {
  const { utility } = splitVariants(className)
  return (
    allow.has(className) ||
    plain.has(utility) ||
    MARKERS.has(utility.replace(/\/.*$/, "")) ||
    /^(?:group|peer)\/[\w-]+$/.test(utility)
  )
}

/** Compiles every class the sources hold with the project's own Tailwind and lists those that generate no CSS. */
export async function unknownClasses(
  project: MockupProject,
  paths: string[],
  cwd: string,
  allow: string[],
): Promise<ClassesOutcome> {
  const system = await loadDesignSystem(project)
  let classList: string[] | null = null
  const names = () => (classList ??= system.getClassList().map((entry) => (Array.isArray(entry) ? entry[0] : entry)))
  const files: string[] = []
  for (const path of paths.length === 0 ? [project.root] : paths.map((named) => resolve(cwd, named))) walk(path, files)
  const styles: string[] = []
  cssFiles(project.root, styles)
  const plain = plainCssClasses([project.css, ...styles])
  const allowed = new Set(allow)
  const unknown: UnknownClass[] = []
  const compiled = new Map<string, boolean>()
  const generates = (classNames: string[]) => {
    const fresh = [...new Set(classNames.filter((className) => !compiled.has(className)))]
    const css = system.candidatesToCss(fresh)
    fresh.forEach((className, index) => compiled.set(className, css[index] !== null))
    return classNames.map((className) => compiled.get(className) === true)
  }
  let classes = 0
  for (const file of files.toSorted()) {
    const source = readFileSync(file, "utf8")
    const starts = lineStarts(source)
    const strings = classStrings(source)
    const knownLists = new Set(
      strings
        .filter((found) => generates(tokens(found).map(({ className }) => className)).some(Boolean))
        .map((found) => found.list),
    )
    for (const found of strings) {
      const parts = tokens(found)
      if (parts.length === 0) continue
      classes += parts.length
      const css = generates(parts.map(({ className }) => className))
      const known = knownLists.has(found.list)
      parts.forEach(({ className, offset }, index) => {
        if (css[index] || isMarker(className, plain, allowed)) return
        const variantUnknown =
          splitVariants(className).prefix !== "" && generates([splitVariants(className).utility])[0]
        if (!known && !variantUnknown && system.parseCandidate(className).length === 0) return
        const { line, column } = position(starts, offset)
        unknown.push({
          file: displayPath(file, cwd),
          line,
          column,
          className,
          suggestion: suggest(system, names, className),
        })
      })
    }
  }
  return { unknown, files: files.length, classes }
}

export function classesText(outcome: ClassesOutcome): string {
  const lines = outcome.unknown.map(
    ({ file, line, column, className, suggestion }) =>
      `${file}:${String(line)}:${String(column)}  ${className}${suggestion === null ? "" : `  (did you mean ${suggestion}?)`}`,
  )
  const files = new Set(outcome.unknown.map(({ file }) => file)).size
  lines.push(
    outcome.unknown.length === 0
      ? `every class generates CSS: ${String(outcome.classes)} classes in ${String(outcome.files)} files`
      : `${String(outcome.unknown.length)} classes generate no CSS, in ${String(files)} of ${String(outcome.files)} files`,
  )
  return lines.join("\n")
}
