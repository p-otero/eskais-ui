import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve } from "node:path"

import { skippedFolders } from "./i18n-files.ts"
import { joined, KeyWords, type CatalogPart, type KeyUse } from "./known-keys.ts"
import { argumentsAt, argumentSpans, closing, codeOnly, lineAt, propertiesAt } from "./migrate-source.ts"

type SourceKeys = { uses: readonly KeyUse[]; parts: readonly CatalogPart[] }

// Spec: a variable that words keys counts from its declaration to the end of its block.
type Binding = { name: string; start: number; end: number; translator?: { namespace: string | undefined } }

const sourceFile = /\.(?:[cm]?[jt]sx?)$/u
const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/u
const nextIntl = /\bfrom\s*["']next-intl(?:\/server)?["']/u
const factoryNames = ["useTranslations", "getTranslations", "createTranslator"]
const declaration = /\b(?:const|let|var)\s+([\w$]+)\s*(?::[^=;]*)?=\s*(?:await\s+)?/gu
const allDeclaration = /\b(?:const|let|var)\s+\[([^\]]*)\]\s*=\s*await\s+Promise\.all\(\s*\[/gu
const literal = /^(["'`])([^"'`$]*)\1$/u

const escaped = (name: string) => name.replaceAll("$", String.raw`\$`)

// Spec: an apostrophe in JSX text isn't a quote.
const codeOf = (source: string) => codeOnly(source.replaceAll(/(?<=\p{L})'(?=\p{L})/gu, " "))

function blockEnd(code: string, from: number): number {
  for (let at = from; at < code.length; at += 1) {
    const char = code[at] ?? ""
    if ("([{".includes(char)) {
      const end = closing(code, at)
      if (end === -1) return code.length
      at = end
    } else if (")]}".includes(char)) return at
  }
  return code.length
}

function factoryPattern(source: string): RegExp {
  const aliases = [...source.matchAll(/\b(?:useTranslations|getTranslations|createTranslator)\s+as\s+([\w$]+)/gu)]
  const names = [...factoryNames, ...aliases.map((match) => escaped(match[1] ?? ""))]
  return new RegExp(String.raw`^(?:await\s+)?(?:${names.join("|")})\s*(?:<[^>(]*>\s*)?\(`, "u")
}

function namespaceOf(args: readonly string[]): string | undefined {
  const [first] = args
  if (first === undefined) return ""
  if (!first.startsWith("{")) return literal.exec(first)?.[2]
  if (!/\bnamespace\b/u.test(first)) return ""
  return /\bnamespace\s*:\s*(["'`])([^"'`$]*)\1/u.exec(first)?.[2]
}

function translatorAt(source: string, code: string, at: number, factory: RegExp): Binding["translator"] {
  const call = factory.exec(code.slice(at))
  if (call === null) return undefined
  return { namespace: namespaceOf(argumentsAt(source, code, at + call[0].length - 1)?.args ?? []) }
}

function bindingsOf(source: string, code: string, factory: RegExp): readonly Binding[] {
  const bound = (name: string, start: number, valueAt: number): Binding => {
    const translator = translatorAt(source, code, valueAt, factory)
    return { name, start, end: blockEnd(code, start), ...(translator === undefined ? {} : { translator }) }
  }
  return [
    ...[...code.matchAll(declaration)].map((match) =>
      bound(match[1] ?? "", match.index, match.index + match[0].length),
    ),
    ...[...code.matchAll(allDeclaration)].flatMap((match) => {
      const values = argumentSpans(code, match.index + match[0].length - 1)
      return (match[1] ?? "").split(",").flatMap((name, index) => {
        const value = values[index]
        return value === undefined ? [] : [bound(name.trim(), match.index, value[0])]
      })
    }),
  ]
}

const bindingAt = (bindings: readonly Binding[], name: string, at: number) =>
  bindings
    .filter((binding) => binding.name === name && binding.start < at && at < binding.end)
    .toSorted((a, b) => b.start - a.start)[0]

function usesOf(source: string, file: string, bindings: readonly Binding[]): readonly KeyUse[] {
  const fromNextIntl = nextIntl.test(source)
  const translators = bindings.flatMap(({ name, translator }) => (translator === undefined ? [] : [escaped(name)]))
  const names = [...new Set(["msg", "t", ...translators])].join("|")
  const call = new RegExp(
    String.raw`(?<![\w$])(${names})(?:\.(?:rich|markup))?\(\s*(["'` +
      "`" +
      String.raw`])([^"'` +
      "`" +
      String.raw`$\\\r\n]+)\2`,
    "gu",
  )
  return [...source.matchAll(call)].flatMap((match): KeyUse[] => {
    const [, name = "", , key = ""] = match
    const at = { file, line: lineAt(source, match.index) }
    const member = source[match.index - 1] === "."
    const binding = member ? undefined : bindingAt(bindings, name, match.index)
    if (binding?.translator !== undefined) {
      const { namespace } = binding.translator
      if (namespace === undefined) return [{ key, words: KeyWords.unseen, ...at }]
      return [{ key: joined(namespace, key), words: KeyWords.catalog, ...at }]
    }
    if (name === "msg") return [{ key, words: KeyWords.app, ...at }]
    if (name !== "t") return []
    return [{ key, words: fromNextIntl && binding === undefined ? KeyWords.unseen : KeyWords.app, ...at }]
  })
}

const memberPath = (expression: string): readonly string[] =>
  /^[\w$]+(?:[.!?]*(?:[\w$]+|\[[^\]]*\]))*$/u.test(expression)
    ? expression
        .replaceAll(/\[\s*["']([^"']+)["']\s*\]/gu, ".$1")
        .replaceAll(/\[[^\]]*\]/gu, ".")
        .split(/[.!?]+/u)
        .filter((part) => part !== "")
    : []

function partsIn(source: string, code: string, open: number, at: string): readonly CatalogPart[] {
  return (propertiesAt(source, code, open)?.properties ?? []).flatMap(({ key, value, start }) => {
    if (key === undefined) return value.startsWith("...") ? [{ at, path: memberPath(value.slice(3).trim()) }] : []
    const under = joined(at, key)
    if (value.startsWith("{")) return partsIn(source, code, code.indexOf("{", start), under)
    return [{ at: under, path: memberPath(value) }]
  })
}

function localeParts(source: string, code: string): readonly CatalogPart[] {
  return [...code.matchAll(/\bdefineLocale(?:\.\w+)?\s*\(/gu)].flatMap((match) => {
    const options = argumentSpans(code, match.index + match[0].length - 1)[1]?.[0]
    if (options === undefined || code[options] !== "{") return []
    return partsIn(source, code, options, "").flatMap(({ at, path }) => {
      const [option, ...under] = at.split(".")
      return option === "base" || option === "messages" ? [{ at: under.join("."), path }] : []
    })
  })
}

// Spec: the i18n adapters read App SDK's keys under the namespace of the library's own `t`.
function adapterParts(
  source: string,
  code: string,
  bindings: readonly Binding[],
  factory: RegExp,
): readonly CatalogPart[] {
  return [...code.matchAll(/\bfrom(?:NextIntl|I18next|Intl)\s*\(/gu)].flatMap((match) => {
    const open = match.index + match[0].length - 1
    const [first = "", options = ""] = argumentsAt(source, code, open)?.args ?? []
    const start = argumentSpans(code, open)[0]?.[0] ?? open
    const translator = bindingAt(bindings, first, open)?.translator ?? translatorAt(source, code, start, factory)
    const section = translator?.namespace ?? /\b(?:namespace|prefix)\s*:\s*(["'`])([^"'`$]+)\1/u.exec(options)?.[2]
    return section === undefined || section === "" ? [] : [{ at: "", path: section.split(".") }]
  })
}

/** The literal keys of `msg("…")` and `t("…")` calls in a source text, and the catalogs' parts it gives App SDK. */
export function keysIn(source: string, file: string): SourceKeys {
  const code = codeOf(source)
  const factory = factoryPattern(source)
  const bindings = bindingsOf(source, code, factory)
  return {
    uses: usesOf(source, file, bindings),
    parts: [...localeParts(source, code), ...adapterParts(source, code, bindings, factory)].filter(
      ({ path }) => path.length > 0,
    ),
  }
}

/** `keysIn` every source under `dirs`, outside dependencies, builds and tests. */
export function scanKeys(dirs: readonly string[], cwd: string): SourceKeys {
  const found: SourceKeys[] = []
  const walk = (path: string) => {
    const stats = statSync(path, { throwIfNoEntry: false })
    if (stats === undefined) return
    if (!stats.isDirectory()) {
      if (sourceFile.test(path) && !testFile.test(path))
        found.push(keysIn(readFileSync(path, "utf8"), relative(cwd, path).replaceAll("\\", "/")))
      return
    }
    for (const name of readdirSync(path)) if (!skippedFolders.has(name) && !name.startsWith(".")) walk(join(path, name))
  }
  for (const dir of dirs) walk(resolve(cwd, dir))
  return { uses: found.flatMap(({ uses }) => uses), parts: found.flatMap(({ parts }) => parts) }
}
