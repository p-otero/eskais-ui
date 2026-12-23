import { applyEdits, lineAt, type Edit } from "../migrate-source.ts"
import { settleImports } from "./imports.ts"
import { declarationRemoved, declarations, names } from "./orphans.ts"
import { Project, type Expression, type Module } from "./project.ts"
import { chainOf, commentAbove, membersOf, quoted, readCode, type Span } from "./syntax.ts"
import { SourceWords, type TakenWord } from "./words.ts"

const testFile = /\.(?:test|spec)\.[cm]?[jt]sx?$/u

export type Leftover = { readonly file: string; readonly line: number; readonly message: string }

type Texts = ReadonlyMap<string, string>

const keyPieces = /^[\w.-]*$/u

// Spec: a key is read where a text holds it or the path to it, or where a template can make it: `orders.${name}`.
function mentions(texts: Iterable<string>): (key: string) => boolean {
  const said = new Set<string>()
  const made = new Map<string, RegExp>()
  for (const text of texts)
    for (const match of text.matchAll(/(["'`])((?:(?!\1)[^\\\n]|\\.)*)\1/gu)) {
      const whole = match[2] ?? ""
      const pieces = whole.split(/\$\{[^}]*\}/u)
      if (pieces.length === 1) said.add(whole.replace(/\.$/u, ""))
      else if (pieces.every((piece) => keyPieces.test(piece)) && pieces.some((piece) => piece.includes(".")))
        made.set(whole, new RegExp(`^${pieces.map((piece) => piece.replaceAll(".", "\\.")).join(".+")}(?:\\.|$)`, "u"))
    }
  return (key) => {
    const parts = key.split(".")
    // Spec: one word alone is any text; a path with a dot is a key's.
    const isSaid = parts.some((_, index) => index > 0 && said.has(parts.slice(0, index + 1).join(".")))
    return isSaid || (parts.length === 1 && said.has(key)) || [...made.values()].some((pattern) => pattern.test(key))
  }
}

// Spec: the comma before it stays, so removing the ones beside it can't overlap.
function memberRemoved({ code, text }: Module, { start, end }: Span): Edit {
  const above = commentAbove({ code, text }, start)
  const after = /^\s*,[^\S\n]*\n?/u.exec(code.slice(end))?.[0].length ?? 0
  return { start: above === "" ? start : text.lastIndexOf(above.trim(), start), end: end + after, text: "" }
}

function unreadMembers(
  { module, span }: Expression,
  prefix: string,
  unread: ReadonlySet<string>,
): { edits: Edit[]; isEmpty: boolean } {
  const members = membersOf(module, span) ?? []
  const parts = members.map((member) => {
    if (member.key === undefined) return { edits: [], isEmpty: false }
    const path = prefix === "" ? member.key : `${prefix}.${member.key}`
    if (unread.has(path)) return { edits: [memberRemoved(module, member)], isEmpty: true }
    if (membersOf(module, member.value) === undefined) return { edits: [], isEmpty: false }
    const inside = unreadMembers({ module, span: member.value }, path, unread)
    return inside.isEmpty ? { edits: [memberRemoved(module, member)], isEmpty: true } : inside
  })
  return {
    edits: parts.flatMap(({ edits }) => edits),
    isEmpty: parts.length > 0 && parts.every(({ isEmpty }) => isEmpty),
  }
}

// Spec: only a call that stands alone, `addWords({ … })`, goes whole.
function statementOf(module: Module, span: Span): Span | undefined {
  const start = module.code.lastIndexOf("\n", module.code.lastIndexOf("(", span.start)) + 1
  const match = /^[\w$]+\s*\(\s*$/u.exec(module.code.slice(start, span.start))
  const after = /^\s*,?\s*\)[^\S\n]*;?[^\S\n]*\n*/u.exec(module.code.slice(span.end))
  return match === null ||
    after === null ||
    chainOf(module, { start, end: span.end + after[0].trimEnd().length })?.root.name === "defineLocale"
    ? undefined
    : { start, end: span.end + after[0].length }
}

/**
 * What the conversion left with nobody to read it, once every file is converted: the words that are beside what they
 * name now leave the catalogs written in source, and a constant or a type another file could have imported is named.
 */
export function leftovers(
  cwd: string,
  { before, after, taken }: { before: Texts; after: Texts; taken: readonly TakenWord[] },
): { changed: Map<string, string>; named: Leftover[] } {
  const changed = new Map<string, string>()
  const named: Leftover[] = []
  const now = new Map(after)
  const project = new Project(cwd, now)
  const words = new SourceWords(project, [...now.keys()])
  const isRead = mentions(now.values())
  const isIn = ({ text, file }: TakenWord) => now.get(file)?.includes(quoted(text)) === true
  const lost = new Set(taken.flatMap((word) => (isIn(word) ? [] : [word.key])))
  const written = new Set(taken.flatMap(({ key }) => (lost.has(key) ? [] : [key])))
  const catalogs = words.every()
  const languages = new Set(catalogs.flatMap(({ code }) => (code === undefined ? [] : [code.split("-")[0]])))
  // Spec: with more languages the keys still word the others, until each definition has its \`translate\`.
  for (const { file, words: held, messages } of languages.size > 1 ? [] : catalogs) {
    const unread = new Set([...held.keys()].filter((key) => written.has(key) && !isRead(key)))
    if (unread.size === 0) continue
    if (messages === undefined || messages.module.file !== file) {
      named.push({
        file,
        line: 1,
        message: `${String(unread.size)} of its words are beside what they name now: ${listed([...unread])}.`,
      })
      continue
    }
    const { module } = messages
    const { edits, isEmpty } = unreadMembers(messages, "", unread)
    const whole = isEmpty ? statementOf(module, messages.span) : undefined
    const text = applyEdits(now.get(file) ?? module.text, whole === undefined ? edits : [{ ...whole, text: "" }])
    if (text !== module.text) changed.set(file, settleImports(text, module.text, []))
  }
  for (const [file, text] of changed) now.set(file, text)
  named.push(...unusedExports(before, now), ...unusedHelpers(project, before, now))
  return { changed, named }
}

const listed = (keys: readonly string[]) =>
  keys.length <= 3 ? keys.join(", ") : `${keys.slice(0, 3).join(", ")} and ${String(keys.length - 3)} more`

function unusedExports(before: Texts, after: Texts): Leftover[] {
  const found: Leftover[] = []
  const files = [...after].flatMap(([file, text]) => (before.get(file) === text || testFile.test(file) ? [] : [file]))
  const uses = (texts: Texts, name: string, home: string) => {
    for (const [file, text] of texts) {
      if (!text.includes(name)) continue
      const source = readCode(text)
      const own = file === home ? declarations(source).filter((each) => each.name === name) : []
      if (names(source, own, name)) return true
    }
    return false
  }
  for (const file of files) {
    let source = readCode(after.get(file) ?? "")
    const { text } = source
    const others = new Map([...after].filter(([other]) => other !== file))
    const gone = new Set<string>()
    for (;;) {
      const every = declarations(source)
      const dead = every.filter(({ name }) => {
        const own = every.filter((each) => each.name === name)
        return !names(source, own, name) && !uses(others, name, file) && uses(before, name, file)
      })
      if (dead.length === 0) break
      for (const { name } of dead) gone.add(name)
      source = readCode(
        applyEdits(
          source.text,
          dead.map((each) => declarationRemoved(source, each)),
        ),
      )
    }
    if (gone.size === 0) continue
    const at = declarations(readCode(text)).find(({ name }) => gone.has(name))?.start ?? 0
    found.push({
      file,
      line: lineAt(text, at),
      message: `nothing here uses ${[...gone].map((name) => `\`${name}\``).join(", ")} any more.`,
    })
  }
  return found
}

const countOf = (text: string, name: string) =>
  readCode(text).code.match(new RegExp(`(?<![\\w$.])${name.replaceAll("$", "\\$")}(?![\\w$])`, "gu"))?.length ?? 0

// Spec: a function that lost its last import: `addWords`, once the words it added are in the definitions.
function unusedHelpers(project: Project, before: Texts, after: Texts): Leftover[] {
  const dropped = new Map<string, { file: string; name: string }>()
  for (const [file, text] of after) {
    const old = before.get(file)
    if (old === undefined || old === text) continue
    const now = project.module(file, text).imports
    for (const [local, { from, imported }] of project.module(file, old).imports) {
      const home = now.has(local) ? undefined : project.fileOf(file, from)
      if (home !== undefined && after.has(home)) dropped.set(`${home}#${imported}`, { file: home, name: imported })
    }
  }
  return [...dropped.values()].flatMap(({ file, name }) => {
    const text = after.get(file) ?? ""
    const at = readCode(text).code.search(new RegExp(`\\bexport\\s+(?:async\\s+)?function\\s+${name}\\b`, "u"))
    const isUsed = [...after].some(([other, own]) => countOf(own, name) > (other === file ? 1 : 0))
    return at === -1 || isUsed
      ? []
      : [{ file, line: lineAt(text, at), message: `nothing here uses \`${name}\` any more.` }]
  })
}
