import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { basename, join, relative, resolve } from "node:path"
import { parseArgs } from "node:util"

import { blockFiles } from "./block-files.ts"
import { textHash } from "./block-text.ts"
import { blocks012 } from "./blocks-012.ts"
import { skippedFolders } from "./i18n-files.ts"
import { actionsBound, actionsDeclared, migrateActionProps, propsTakenApart } from "./migrate-action-props.ts"
import { migrateApp } from "./migrate-app.ts"
import { importsMovedBlockNames, migrateBlockImports } from "./migrate-block-imports.ts"
import {
  addAgain,
  copiedBlock,
  CopyKind,
  copyKindOf,
  isEditedCopy,
  olderCopy,
  olderNotes,
  type FoundNote,
  type OlderCopy,
} from "./migrate-copies.ts"
import { migrateEntries } from "./migrate-entries.ts"
import { protectedMark } from "./fields/account.ts"
import { FieldsMigration, todoNotes } from "./migrate-fields.ts"
import { leftovers } from "./fields/leftovers.ts"
import { UnreadSchemas } from "./fields/unread-schemas.ts"
import { migrateHooks } from "./migrate-hooks.ts"
import { migrateLabels } from "./migrate-labels.ts"
import { migrateBulk } from "./migrate-bulk.ts"
import { migrateOutcomes } from "./migrate-outcomes.ts"
import { migrateResults } from "./migrate-results.ts"
import { migrateFormResults } from "./migrate-form-results.ts"
import { migrateResourceActions } from "./migrate-resource-actions.ts"
import { importsMovedNames, migrateMovedNames } from "./migrate-moved-names.ts"
import { migrateNames } from "./migrate-names.ts"
import { migrateRules } from "./migrate-rules.ts"
import { codeOnly, importsAppSdk, importsSources, lineIn, type MigrationNote } from "./migrate-source.ts"
import { migrateTypes, projectTsc, typeErrors, unexplained, type TscError } from "./migrate-types.ts"
import { keptMark } from "./fields/writer.ts"

export const migrateUsage = `app-sdk migrate [paths…] [--check]

Rewrites the app's files and the blocks it copied from App SDK 0.12 to 0.13: the decision names (Allowed, refuse,
refusalReason, AppActionRefusedError…), the testing helpers 0.13 replaced, and each definition: a resource's schema, columns, fields
and filters become one function per field, with its label from the catalog. What it can't read stays under a
\`TODO(app-sdk migrate)\` comment that says what to write, and what's converted but can behave otherwise has a
\`REVIEW(app-sdk migrate)\` one. \`${keptMark}\` written in either comment, or in the one right under it, says the place
stays as it is, and it no longer counts. It lists each copied block file it
had to touch, by the item to add again with --overwrite. It names the blocks an earlier 0.13
release shipped and this one changed, and writes none of them. Then it runs the project's tsc and
rewrites what its errors point at: \`answer === true\` on a decision and a controller's \`allowed\`. Lists what it
couldn't rewrite, by line, and exits with 1 while one has no answer. Reads every source file under the paths (the project by default) that imports
@eskais/app-sdk. --check writes nothing, skips tsc and exits with 1 also when a file would change.`

const propsSpread = /\{\.\.\.([\w$]+)\.props\}/gu

type Spread = MigrationNote & { action: string | undefined }

// Spec: `props` asks in the NavDialogs before an action that confirms, and fails with why where there are none. The
// note is about the project, not this run: each spread of a `useAction`'s props whose action confirms is listed until
// something renders them.
function spreadProps(source: string): Spread[] {
  const bound = actionsBound(source)
  if (bound.size === 0) return []
  return codeOnly(source)
    .split("\n")
    .flatMap((line, index) =>
      [...line.matchAll(propsSpread)].flatMap(([, name = ""]) =>
        bound.has(name)
          ? [
              {
                line: index + 1,
                action: bound.get(name),
                message: `${name}.props asks before an action that confirms in <NavDialogs />, which nothing here renders: render it under the <DataLayer>, or a press of one that confirms fails with why.`,
              },
            ]
          : [],
      ),
    )
}

type Pass = (source: string) => { source: string; notes: MigrationNote[] }

/** The rewrites in order: a TypeScript file (`typed`) gets typed helpers. */
export function passesFor(typed: boolean): Pass[] {
  return [
    migrateMovedNames,
    migrateBlockImports,
    migrateActionProps,
    (text) => migrateNames(text, typed),
    migrateApp,
    migrateHooks,
    migrateResults,
    migrateOutcomes,
    migrateBulk,
    migrateFormResults,
    migrateResourceActions,
    migrateRules,
    migrateLabels,
    migrateEntries,
  ]
}

const sourceFile = /(?<!\.d)\.(?:[cm]?[jt]sx?)$/u

function sourcesUnder(path: string): string[] {
  if (!statSync(path).isDirectory()) return sourceFile.test(path) ? [path] : []
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return skippedFolders.has(entry.name) || entry.name.startsWith(".") ? [] : sourcesUnder(join(path, entry.name))
    }
    return sourceFile.test(entry.name) ? [join(path, entry.name)] : []
  })
}

/** `app-sdk migrate`: rewrites a 0.12 app and its copied blocks to 0.13, and lists what's left by hand. */
export function appMigrate(args: readonly string[], cwd: string, log: (line: string) => void): number {
  const { values, positionals } = parseArgs({
    args: [...args],
    options: { check: { type: "boolean", default: false } },
    allowPositionals: true,
  })
  const roots = (positionals.length === 0 ? ["."] : positionals).map((path) => resolve(cwd, path))
  const name = (file: string) => relative(cwd, file).replaceAll("\\", "/")
  const files = [...new Set(roots.flatMap(sourcesUnder))]
  const original = new Map<string, string>()
  const changed = new Map<string, string>()
  const notes = new Map<string, FoundNote[]>()
  const addNotes = (file: string, found: readonly MigrationNote[], text: string) => {
    if (found.length > 0) notes.set(file, [...(notes.get(file) ?? []), ...found.map((note) => ({ ...note, text }))])
  }

  const untouched = new Map<string, string>()
  const copies = new Map<string, { item: string; kind: CopyKind; source: string }>()
  const older = new Map<string, OlderCopy>()
  const edited: string[] = []
  const renamed = new Map<string, string>()
  const spread = new Map<string, { notes: Spread[]; text: string }>()
  const asking = new Map<string, boolean>()
  let drawsDialogs = false
  const apart: (string | undefined)[] = []
  for (const file of files) {
    const source = readFileSync(file, "utf8")
    drawsDialogs ||= codeOnly(source).includes("<NavDialogs")
    apart.push(...propsTakenApart(source))
    for (const [action, asks] of actionsDeclared(source)) asking.set(action, asks || asking.get(action) === true)
    const item = blockFiles[basename(file)]
    if (item !== undefined && blocks012[basename(file)]?.includes(textHash(source)) === true) {
      untouched.set(file, item)
      continue
    }
    const earlier = olderCopy(basename(file), source)
    if (earlier !== undefined) older.set(name(file), earlier)
    if (isEditedCopy(basename(file), source)) edited.push(name(file))
    const kind = item === undefined || earlier !== undefined ? undefined : copyKindOf(basename(file), source)
    if (item !== undefined && kind !== undefined) copies.set(file, { item, kind, source })
    if (!importsAppSdk(source) && !importsMovedBlockNames(source) && !importsMovedNames(source)) {
      if (importsSources(source) || todoNotes(source).length > 0) renamed.set(file, source)
      continue
    }
    original.set(file, source)
    let text = source
    for (const pass of passesFor(/\.[cm]?tsx?$/u.test(file))) {
      const result = pass(text)
      addNotes(file, result.notes, text)
      text = result.source
    }
    renamed.set(file, text)
    if (text !== source) changed.set(file, text)
    const props = spreadProps(text)
    if (props.length > 0) spread.set(file, { notes: props, text })
  }
  const fields = new FieldsMigration(cwd, files, renamed)
  const unchecked = new Set<string>()
  for (const [file, text] of renamed) {
    if (copies.has(file)) continue
    const defined = fields.rewrite(file, text)
    addNotes(file, defined.notes, defined.source)
    if (fields.lacksKit(file, defined.source)) unchecked.add(file)
    if (defined.source === text) continue
    if (!original.has(file)) original.set(file, text)
    changed.set(file, defined.source)
  }
  // Spec: a word its definition holds now, or a constant only the old form read, is nobody's to keep.
  const before = new Map(files.map((file) => [file, renamed.get(file) ?? readFileSync(file, "utf8")]))
  const read = new Map([...before].map(([file, text]) => [file, changed.get(file) ?? text]))
  const schemas = new UnreadSchemas(cwd, read, positionals.length === 0)
  for (const [file, text] of schemas.settle(fields.converted())) {
    if (!original.has(file)) original.set(file, before.get(file) ?? text)
    changed.set(file, text)
  }
  for (const [file, { notes: found, text }] of schemas.notes) addNotes(file, found, text)
  const whole = new Map([...read].map(([file, text]) => [file, changed.get(file) ?? text]))
  const remains = leftovers(cwd, { before, after: whole, taken: fields.taken() })
  for (const [file, text] of remains.changed) {
    if (!original.has(file)) original.set(file, before.get(file) ?? text)
    changed.set(file, text)
  }
  let unknownSpreads = 0
  if (!drawsDialogs) {
    unknownSpreads += apart.filter((action) => action === undefined || asking.get(action) !== false).length
    for (const [file, found] of spread) {
      const known = found.notes.filter(({ action }) => action !== undefined && asking.has(action))
      unknownSpreads += found.notes.length - known.length
      const asks = known.filter(({ action }) => action !== undefined && asking.get(action) === true)
      addNotes(
        file,
        asks.map(({ line, message }) => ({ line, message })),
        found.text,
      )
    }
  }
  const readded = new Set([
    ...untouched.values(),
    ...[...copies.values()].filter(({ kind }) => kind === CopyKind.changed).map(({ item }) => item),
  ])
  for (const [file, { item, kind }] of copies) if (kind === CopyKind.kept && !readded.has(item)) copies.delete(file)

  const write = () => {
    for (const [file, source] of changed) writeFileSync(file, source)
  }
  const tsc = projectTsc(cwd)
  if (values.check) log("--check reads the names only: the rewrites tsc points at run when you migrate.")
  else if (tsc === undefined) {
    log(
      "TypeScript isn't installed here: `answer === true` on a decision and a controller's `allowed` are left as they are.",
    )
  } else if (original.size > 0) {
    write()
    let left = new Map<string, { notes: MigrationNote[]; text: string }>()
    let errors: TscError[] = []
    let settled = false
    for (let round = 0; round < 4; round += 1) {
      const current = new Map([...original.keys()].map((file) => [file, changed.get(file) ?? original.get(file) ?? ""]))
      errors = typeErrors(tsc, cwd)
      const rewritten = migrateTypes(errors, current, fields.currency())
      left = new Map(
        [...rewritten].map(([file, result]) => [file, { notes: result.notes, text: current.get(file) ?? "" }]),
      )
      let moved = false
      for (const [file, result] of rewritten) {
        if (result.source === current.get(file)) continue
        changed.set(file, result.source)
        moved = true
      }
      if (!moved) {
        settled = true
        break
      }
      write()
    }
    for (const [file, found] of left) addNotes(file, found.notes, found.text)
    const finalOf = (file: string) => changed.get(file) ?? original.get(file) ?? ""
    const placed = new Map(
      [...notes].map(([file, found]) => [
        file,
        found.map((note) => ({ ...note, line: lineIn(note.text, finalOf(file), note.line) })),
      ]),
    )
    // Spec: without the registry's fields every field is `any`, so what tsc still says of these files isn't theirs.
    const checked = (settled ? errors : typeErrors(tsc, cwd)).filter(({ file }) => !unchecked.has(file))
    for (const [file, found] of unexplained(checked, original, placed)) {
      addNotes(file, found, finalOf(file))
    }
  }

  if (!values.check) write()
  for (const file of changed.keys()) {
    log(`${values.check ? "would rewrite" : "rewrote"} ${name(file)}`)
  }
  const touched = [...new Set([...notes.keys(), ...changed.keys(), ...copies.keys()])]
  const shipped = [...new Set(untouched.values())].toSorted()
  const readd =
    shipped.length === 0
      ? []
      : [
          `${String(untouched.size)} ${untouched.size === 1 ? "file is a 0.12 copy" : "files are 0.12 copies"} of App SDK blocks, untouched: add ${shipped.length === 1 ? "it" : "them"} again with ${addAgain(shipped)}, then migrate again.`,
        ]
  const marks = touched.flatMap((file) => {
    const found = notes.get(file) ?? []
    const copy = copies.get(file)
    const final = changed.get(file) ?? original.get(file) ?? copy?.source ?? renamed.get(file) ?? ""
    const block = copy === undefined ? undefined : copiedBlock(file, copy.source, final)
    const placed = (block === undefined ? found : [block]).map((entry) => ({
      line: lineIn(entry.text, final, entry.line),
      message: entry.message,
      isReview: "review" in entry && entry.review === true,
      isKept: "kept" in entry && entry.kept === true,
    }))
    return placed
      .toSorted((a, b) => a.line - b.line)
      .map(({ line, message, ...state }) => ({ text: `${name(file)}:${String(line)} ${message}`, ...state }))
  })
  const kept = marks.filter(({ isKept }) => isKept).length
  const open = marks.filter(({ isKept }) => !isKept)
  const left = open.flatMap(({ text, isReview }) => (isReview ? [] : [text]))
  const reviews = open.flatMap(({ text, isReview }) => (isReview ? [text] : []))
  for (const line of [...readd, ...left]) log(line)
  if (unknownSpreads > 0) {
    log(
      `${String(unknownSpreads)} ${unknownSpreads === 1 ? "useAction's props spread names an action" : "useAction props spreads name actions"} this can't read here: if one confirms, render <NavDialogs /> under the <DataLayer>, or its press fails with why.`,
    )
  }
  if (unchecked.size > 0)
    log(
      `${String(unchecked.size)} ${unchecked.size === 1 ? "file imports" : "files import"} the registry's fields: add them with ${addAgain(["fields"])}, then migrate again to type-check ${unchecked.size === 1 ? "it" : "them"}.`,
    )
  const unfinished = left.length + readd.length + (unchecked.size > 0 ? 1 : 0)
  if (changed.size > 0 && !values.check) log("Run your formatter on the rewritten files.")
  log(
    `${String(changed.size)} ${changed.size === 1 ? "file" : "files"} ${values.check ? "to rewrite" : "rewritten"}, ${String(unfinished)} ${unfinished === 1 ? "place" : "places"} to finish by hand.`,
  )
  for (const line of olderNotes(older, edited)) log(line)
  if (kept > 0) log(`${String(kept)} ${kept === 1 ? "place stays" : "places stay"} as you answered: \`${keptMark}\`.`)
  if (remains.named.length > 0) {
    log(
      `${String(remains.named.length)} ${remains.named.length === 1 ? "file keeps" : "files keep"} what nothing in the files read uses now: delete it unless something outside them does.`,
    )
    for (const { file, line, message } of remains.named)
      log(
        `  ${name(file)}:${String(lineIn(whole.get(file) ?? "", changed.get(file) ?? whole.get(file) ?? "", line))} ${message}`,
      )
  }
  if (reviews.length > 0) {
    log(
      `${String(reviews.length)} ${reviews.length === 1 ? "rule" : "rules"} to look at: converted, and ${reviews.length === 1 ? "it can" : "each can"} apply where it didn't. Delete the comment once you have, or answer it with \`${keptMark}\`.`,
    )
    for (const line of reviews) log(`  ${line}`)
  }
  const opened = left.filter((line) => line.includes(protectedMark))
  if (opened.length > 0) {
    log(
      `${String(opened.length)} ${opened.length === 1 ? "permission" : "permissions"} to review: ${opened.length === 1 ? "this rule" : "each of these rules"} said who sees or changes a value, and nothing does until you write it.`,
    )
    for (const line of opened) log(`  ${line}`)
  }
  return unfinished > 0 || (values.check && changed.size > 0) ? 1 : 0
}
