import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"

import { isRecord, isString } from "../core/guards.ts"
import { blockFiles } from "./block-files.ts"
import {
  applyEdits,
  closing,
  codeOnly,
  rewriteImports,
  rootEntry,
  usesName,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

const Field = { allowed: "allowed", decision: "decision", kind: "kind", currency: "currency" } as const

const decisionKind = { name: "DecisionKind", entry: rootEntry, type: false }
const decisionOf = { name: "decisionOf", entry: rootEntry, type: false }
const refusalKind = { name: "RefusalKind", entry: rootEntry, type: false }
const diagnostic = /^(.+?)\((\d+),(\d+)\): error TS(\d+): (.*)$/u
const decisionType = /'[^']*\b(?:Decision|DeniedDecision|AllowedDecision|ApprovalDecision|Refused)\b[^']*'/u

/** Spec: section 6.2 of the 0.13 RFC, what `AppActionRefusedError`'s fields became on `ActionRefusedError`. */
const errorFields: Readonly<Record<string, string>> = {
  refusal: "decision",
  reason: "decision.reason",
  text: "decision.reason",
}

export type TscError = { file: string; line: number; column: number; code: number; message: string }

/** The project's `tsc`, or undefined when TypeScript isn't installed. */
export function projectTsc(cwd: string): string | undefined {
  try {
    const manifest = createRequire(join(cwd, "package.json")).resolve("typescript/package.json")
    const read: unknown = JSON.parse(readFileSync(manifest, "utf8"))
    const bin = isRecord(read) && isRecord(read.bin) ? read.bin.tsc : undefined
    return isString(bin) ? join(dirname(manifest), bin) : undefined
  } catch {
    return undefined
  }
}

function withoutComments(json: string): string {
  let out = ""
  let at = 0
  while (at < json.length) {
    const char = json[at] ?? ""
    if (char === '"') {
      let end = at + 1
      while (end < json.length && json[end] !== '"') end += json[end] === "\\" ? 2 : 1
      out += json.slice(at, end + 1)
      at = end + 1
    } else if (json.startsWith("//", at)) {
      const end = json.indexOf("\n", at)
      at = end === -1 ? json.length : end
    } else if (json.startsWith("/*", at)) {
      const end = json.indexOf("*/", at + 2)
      at = end === -1 ? json.length : end + 2
    } else {
      out += char
      at += 1
    }
  }
  return out.replaceAll(/,(\s*[}\]])/gu, "$1")
}

function configsOf(cwd: string): string[] {
  const configs: string[] = []
  const visit = (path: string) => {
    const file = existsSync(path) && !path.endsWith(".json") ? join(path, "tsconfig.json") : path
    if (configs.includes(file) || !existsSync(file)) return
    configs.push(file)
    let parsed: unknown
    try {
      parsed = JSON.parse(withoutComments(readFileSync(file, "utf8")))
    } catch {
      return
    }
    const references = isRecord(parsed) && Array.isArray(parsed.references) ? parsed.references : []
    for (const reference of references) {
      if (isRecord(reference) && isString(reference.path)) visit(resolve(dirname(file), reference.path))
    }
  }
  visit(join(cwd, "tsconfig.json"))
  return configs
}

/** Runs the project's `tsc` on every config and reads its errors. */
export function typeErrors(tsc: string, cwd: string): TscError[] {
  return configsOf(cwd).flatMap((config) => {
    const run = spawnSync(process.execPath, [tsc, "--noEmit", "--pretty", "false", "-p", config], {
      cwd,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    })
    return `${run.stdout}\n${run.stderr}`.split(/\r?\n/u).flatMap((line) => {
      const match = diagnostic.exec(line)
      if (match === null) return []
      return [
        {
          file: resolve(dirname(config), match[1] ?? ""),
          line: Number(match[2]),
          column: Number(match[3]),
          code: Number(match[4]),
          message: match[5] ?? "",
        },
      ]
    })
  })
}

function offsetOf(source: string, line: number, column: number): number {
  let at = 0
  for (let current = 1; current < line; current += 1) at = source.indexOf("\n", at) + 1
  return at + column - 1
}

const identifier = /^[A-Za-z_$][\w$]*/u

function comparisonAt(code: string, at: number): { operandEnd: number; end: number; equal: boolean } | undefined {
  let index = at
  while (index < code.length) {
    const char = code[index] ?? ""
    if (char === "(" || char === "[" || char === "{") {
      const close = closing(code, index)
      if (close === -1) return undefined
      index = close + 1
      continue
    }
    const operator = /^\s*([!=]==?)\s*true\b/u.exec(code.slice(index))
    if (operator !== null) {
      return { operandEnd: index, end: index + operator[0].length, equal: operator[1]?.startsWith("=") ?? false }
    }
    if (/[;,)\]}\n?&|]/u.test(char) && !(char === "?" && code[index + 1] === ".")) return undefined
    index += 1
  }
  return undefined
}

// Spec: TypeScript's "'x' is of type 'unknown'": a check that 0.12's `isRefusal` took on any value.
const unknownValue = 18_046

const readDecision = (owner: string, negation: string) =>
  `(decisionOf(${owner})?.kind ?? DecisionKind.allowed) ${negation === "!" ? "!==" : "==="} DecisionKind.allowed`

function editFor(
  source: string,
  code: string,
  error: TscError,
  currency: string | undefined,
): Edit | MigrationNote | undefined {
  const at = offsetOf(source, error.line, error.column)
  const word = identifier.exec(source.slice(at))?.[0]
  if (error.code === 2339 && word === "submit" && /on type 'ActionState</u.test(error.message))
    return { start: at, end: at + word.length, text: "run" }
  if (error.code === 2339 && word === "execute" && /on type '(?:Approvals|ApprovalSource)\b/u.test(error.message))
    return { start: at, end: at + word.length, text: "run" }
  if (error.code === 2722 && /^[\w$.]*\.(?:create|update|remove)\s*\(/u.test(source.slice(at)))
    return {
      line: error.line,
      message:
        "a service's `create`, `update` and `remove` are optional: type it as `WritableService` (`restService` and `memoryService` give one), or call `writesOf(service)`, which refuses a write the service lacks.",
    }
  if (
    (error.code === 2345 || error.code === 2322) &&
    /'DecisionAnswer' is not assignable to [\w ]*type 'Decision'/u.test(error.message)
  )
    return {
      line: error.line,
      message:
        "0.12's `Allowed` became `DecisionAnswer`, what a `can` answers; a value from `check`, `combine` or `toDecision` is a `Decision`: type it so.",
    }
  if (
    (error.code === 2345 || error.code === 2322) &&
    /'AppActor<unknown>' is not assignable to (?:parameter of )?type 'AppActor<(?!unknown>)/u.test(error.message)
  )
    return {
      line: error.line,
      message:
        "`app.as(user)` answers `AppActor<unknown>` here: defineApp reads its user's type from `me: () => api.me()` now, not from a `permissions` function. Give it `me`, or write `defineApp<Me>({ … })`, and it answers the `AppActor<Me>` this expects.",
    }
  if (error.code === 2339 && word === "execute" && /on type '(?:Action|AnyAction|Command)\b/u.test(error.message))
    return {
      line: error.line,
      message:
        "an action's `execute` is internal: run it as `app.as(user).run(action, { on, input })`, which parses the input and checks; `{ check: false }` for a seed or a script.",
    }
  const missing = /Cannot find module '[^']*\/([\w-]+)'/u.exec(error.message)?.[1]
  const item = missing === undefined ? undefined : (blockFiles[`${missing}.tsx`] ?? blockFiles[`${missing}.ts`])
  if (error.code === 2307 && item !== undefined)
    return {
      line: error.line,
      message: `\`${missing ?? ""}\` isn't here: add it with \`npx shadcn@4.23.0 add @eskais/${item}\`.`,
    }
  if (error.code === 2339 && word === Field.currency && /on type 'Locale'/u.test(error.message)) {
    const owner = /([\w$]+(?:\.[\w$]+)*)\??\.$/u.exec(source.slice(0, at))
    if (currency !== undefined && owner !== null)
      return { start: owner.index, end: at + word.length, text: JSON.stringify(currency) }
    return {
      line: error.line,
      message:
        "a locale has no currency now: it's said once in `defineApp({ money: { currency, units } })`. `useFormat()` reads it, and `format(locale)` takes it as `{ currency }`.",
    }
  }
  // Spec: 0.12's `label` took any text and answered it when it wasn't one of the values.
  if (
    error.code === 2345 &&
    /Argument of type 'string(?: \| undefined)?' is not assignable to parameter of type '"/u.test(error.message)
  ) {
    const call = /([\w$]+(?:\.[\w$]+)*)\.label\(\s*$/u.exec(source.slice(0, at))
    const argument = /^([\w$]+(?:\??\.[\w$]+)*)\s*\)/u.exec(source.slice(at))
    if (call !== null && argument !== null && !/'string \| undefined'/u.test(error.message))
      return {
        start: call.index,
        end: at + argument[0].length,
        text: `(${call[1] ?? ""}.ownLabel(${argument[1] ?? ""}) ?? ${argument[1] ?? ""})`,
      }
    if (call !== null)
      return {
        line: error.line,
        message:
          "`label` takes one of its values now; `ownLabel(text)` takes any text, and answers `undefined` when it isn't one of them.",
      }
  }
  const options = /\boptions\s*\??\.\s*$/u.exec(code.slice(0, at))
  if (error.code === 2339 && word === "keywords" && options !== null)
    return { start: options.index, end: at + word.length, text: "palette.keywords" }
  if (/'ActionDone<[^']*'/u.test(error.message))
    return {
      line: error.line,
      message:
        "every `onSuccess` (0.12's `onDone`) of an action gets `{ action, id, result, is }` now, not the bare result: `onSuccess: ({ result }) => …`.",
    }
  if (error.code === 2339 && word === "check" && /on type '(?:Action|AnyAction|Command)\b/u.test(error.message))
    return {
      line: error.line,
      message:
        "an action's and a command's `check` is internal: ask as someone, `app.as(user).check(action, { on })`, or read `useAction(action, { on }).decision` in React.",
    }
  if (
    (error.code === 2339 || error.code === 2551) &&
    word === Field.allowed &&
    /Property 'allowed' does not exist/u.test(error.message)
  ) {
    const after = code.slice(at + word.length).trimStart()
    const before = code.slice(0, at).trimEnd()
    const shorthand = (after.startsWith(",") || after.startsWith("}")) && !before.endsWith(".")
    return { start: at, end: at + word.length, text: shorthand ? "decision: allowed" : "decision" }
  }
  if (
    (error.code === 2339 || error.code === 2551) &&
    word !== undefined &&
    /on type 'ActionRefusedError'/u.test(error.message)
  ) {
    const owner = /([\w$]+(?:\.[\w$]+)*)\.$/u.exec(source.slice(0, at))?.[1]
    if (word === Field.kind && owner !== undefined) {
      const decision = `${owner}.decision`
      return {
        start: at - owner.length - 1,
        end: at + word.length,
        text: `(${decision}.kind === DecisionKind.denied ? ${decision}.code : RefusalKind.unavailable)`,
      }
    }
    const field = errorFields[word]
    if (field !== undefined && word !== Field.kind) return { start: at, end: at + word.length, text: field }
    return {
      line: error.line,
      message: `ActionRefusedError has no \`${word}\`: read \`error.decision\`.`,
    }
  }
  if (error.code === 2339 && word === "kind" && !decisionType.test(error.message)) {
    const owner = /([\w$.?!]+)\.$/u.exec(source.slice(0, at))?.[1]
    const test = owner === undefined ? undefined : /^kind\s*([!=])==\s*DecisionKind\.allowed\b/u.exec(source.slice(at))
    if (owner !== undefined && test !== undefined && test !== null)
      return { start: at - owner.length - 1, end: at + test[0].length, text: readDecision(owner, test[1] ?? "") }
  }
  if (error.code === unknownValue) {
    const test = /^([\w$]+(?:(?:\?\.|\.)[\w$]+|!)*?)\.kind\s*([!=])==\s*DecisionKind\.allowed\b/u.exec(source.slice(at))
    if (test !== null) return { start: at, end: at + test[0].length, text: readDecision(test[1] ?? "", test[2] ?? "") }
  }
  if (
    error.code === 2339 &&
    (word === "reason" || word === "kind") &&
    /on type '(?:true \| )?Decision'/u.test(error.message)
  ) {
    return {
      line: error.line,
      message: /'true \| Decision'/u.test(error.message)
        ? "a `true` beside a decision: write `{ kind: DecisionKind.allowed }` in its place."
        : "narrow the decision with `decision.kind !== DecisionKind.allowed` before reading its reason.",
    }
  }
  if (error.code === 2367 && /'boolean'|'true'/u.test(error.message) && decisionType.test(error.message)) {
    const comparison = comparisonAt(code, at)
    if (comparison === undefined)
      return { line: error.line, message: "compare the decision's `kind` with `DecisionKind.allowed`." }
    const operand = source.slice(at, comparison.operandEnd).trim()
    const access = /\| undefined'/u.test(error.message) ? "?." : "."
    return {
      start: at,
      end: comparison.end,
      text: `${operand}${access}kind ${comparison.equal ? "===" : "!=="} DecisionKind.allowed`,
    }
  }
  return undefined
}

// Spec: 0.12's `error.reason ?? error.text` both read `error.decision.reason` in 0.13.
const sameFallback = /\((\w+\.decision\.reason) \?\? \1\)|\b(\w+\.decision\.reason) \?\? \2\b/gu

/**
 * The rewrites that need types (RFC 6.2): `answer === true` on a `Decision`, a controller's `allowed` that became
 * `decision`, and `AppActionRefusedError`'s fields, found by the errors the project's `tsc` reports in `files`. A
 * locale's `currency` becomes `currency`, the one the project's app says.
 */
export function migrateTypes(
  errors: readonly TscError[],
  files: ReadonlyMap<string, string>,
  currency?: string,
): Map<string, { source: string; notes: MigrationNote[] }> {
  const out = new Map<string, { source: string; notes: MigrationNote[] }>()
  for (const [file, source] of files) {
    const mine = errors.filter((error) => resolve(error.file) === resolve(file))
    if (mine.length === 0) continue
    const code = codeOnly(source)
    const edits: Edit[] = []
    const notes: MigrationNote[] = []
    for (const error of mine) {
      const found = editFor(source, code, error, currency)
      if (found === undefined) continue
      if ("text" in found) edits.push(found)
      else notes.push(found)
    }
    if (edits.length === 0 && notes.length === 0) continue
    const rewritten = applyEdits(source, edits).replaceAll(sameFallback, "$1$2")
    const needed = [decisionKind, decisionOf, refusalKind].filter((name) => usesName(rewritten, name.name))
    const result = needed.length > 0 ? rewriteImports(rewritten, new Set(), needed) : rewritten
    out.set(file, { source: result, notes })
  }
  return out
}

/**
 * What still doesn't build in a migrated file once the rewrites are done and no note covers its line, with the
 * compiler's words: every site left to finish is listed, also one no rule knows.
 */
export function unexplained(
  errors: readonly TscError[],
  files: ReadonlyMap<string, string>,
  noted: ReadonlyMap<string, readonly MigrationNote[]>,
): Map<string, MigrationNote[]> {
  const out = new Map<string, MigrationNote[]>()
  for (const file of files.keys()) {
    const mine = (noted.get(file) ?? []).filter((note) => note.review !== true)
    const known = new Set(mine.map((note) => note.line))
    const named = (error: TscError) => {
      const name = /member (?:named )?'(\w+)'/u.exec(error.message)?.[1]
      return name !== undefined && mine.some((note) => note.message.includes(name))
    }
    const left = errors.filter(
      (error) => resolve(error.file) === resolve(file) && !known.has(error.line) && !named(error),
    )
    const lines = [...new Map(left.map((error) => [error.line, error])).values()]
    if (lines.length > 0)
      out.set(
        file,
        lines.map((error) => ({
          line: error.line,
          message: `still doesn't build: ${error.message} (TS${String(error.code)})`,
        })),
      )
  }
  return out
}
