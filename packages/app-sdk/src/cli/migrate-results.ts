import {
  appSdkImports,
  applyEdits,
  argumentsAt,
  closing,
  codeOnly,
  lineAt,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

const okValue = ".then((result) => (result.ok ? result.value : undefined))"

function valueUsed(code: string, at: number): boolean {
  const before = code
    .slice(0, at)
    .replace(/\s*await\s*$/u, "")
    .trimEnd()
  return /(?:[=(,?:[]|&&|\|\||\?\?|\breturn)$/u.test(before) && !before.endsWith("=>")
}

type Runner = { hook: string; method: string; rename?: string }

const runners: readonly Runner[] = [
  { hook: "useAction", method: "run" },
  { hook: "useActionDialog", method: "submit", rename: "run" },
  { hook: "useBulkAction", method: "run" },
  { hook: "useBulkAction", method: "retryFailed" },
  { hook: "useWorkflow", method: "run" },
]

const blockRunners = ["runAction", "runActionNow"]

// Spec: names only 0.13 has and migrate never writes: a file importing one already reads runs as results.
const resultNames = ["ActionResult", "ActionFailure", "throwIfFailed"]

const resultNote =
  "`run` resolves with `{ ok, value }` or `{ ok: false, reason, message }` now: read `value` once `ok`."
const catchNote =
  "this `run` never rejects now: a failure is `{ ok: false, reason, message }` and shows at its place, so the `try`/`catch` or `.catch` no longer sees it; read `result.ok`."
const blockRunNote =
  "`runAction` and `runActionNow` never reject now: a failure is `{ ok: false, reason, message }`, so this `try`/`catch` no longer sees it; read `result.ok`, or wrap the call in `throwIfFailed(…)` where a failure must throw (an agent's step)."
const throwNote =
  "`app.as(user).run` never rejects now: a failure is `{ ok: false, reason, message }`, so this `try`/`catch` no longer sees it; read `result.ok`."

function runNames(code: string, hook: string, method: string) {
  const states: string[] = []
  const runs: { name: string; key: readonly [number, number] | undefined }[] = []
  const declared: (readonly [number, number])[] = []
  const pattern = new RegExp(`(?:const|let)\\s+([\\w$]+|\\{[^{}]*\\})\\s*=\\s*${hook}\\s*(?:<[^\\n]*?>)?\\(`, "gu")
  for (const match of code.matchAll(pattern)) {
    const bound = match[1] ?? ""
    declared.push([match.index, match.index + match[0].length])
    const found = new RegExp(`(?<=[{,]\\s*)${method}\\b(?:\\s*:\\s*([\\w$]+))?`, "u").exec(bound)
    if (!bound.startsWith("{")) states.push(bound)
    else if (found) {
      const at = match.index + match[0].indexOf(bound) + found.index
      runs.push({ name: found[1] ?? method, key: [at, at + method.length] })
    }
  }
  return { states, runs, declared }
}

function insideTry(code: string, at: number): boolean {
  for (const match of code.slice(0, at).matchAll(/\btry\s*\{/gu)) {
    const close = closing(code, match.index + match[0].length - 1)
    if (close === -1 || close > at) return true
  }
  return false
}

function actorCalls(code: string): { from: number; open: number }[] {
  const calls: { from: number; open: number }[] = []
  const actors = [...code.matchAll(/(?:const|let)\s+([\w$]+)\s*=\s*[\w$.]*\.as\s*\(/gu)].map((match) => match[1] ?? "")
  for (const actor of actors)
    for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${actor}\\s*\\.\\s*run\\s*\\(`, "gu")))
      calls.push({ from: match.index, open: match.index + match[0].length - 1 })
  for (const match of code.matchAll(/\.as\s*\(/gu)) {
    const close = closing(code, match.index + match[0].length - 1)
    const chained = close === -1 ? null : /^\s*\.\s*run\s*\(/u.exec(code.slice(close + 1))
    const owner = /[\w$.]*$/u.exec(code.slice(0, match.index))?.[0] ?? ""
    if (chained) calls.push({ from: match.index - owner.length, open: close + chained[0].length })
  }
  return calls
}

function readsResult(code: string, start: number, open: number): boolean {
  const before = code.slice(0, start).replace(/\s*await\s*$/u, "")
  const after = code.slice(closing(code, open) + 1)
  if (/\bthrowIfFailed\s*\(\s*$/u.test(before) || /^\s*\.then\s*\(\s*throwIfFailed\b/u.test(after)) return true
  if (/^\s*\.then\s*\(\s*\(\s*result\s*\)\s*=>\s*\(\s*result\.ok\b/u.test(after)) return true
  const bound = /(?:const|let)\s+([\w$]+)\s*=\s*$/u.exec(before)?.[1]
  return bound !== undefined && new RegExp(`(?<![\\w$.])${bound}\\s*\\.\\s*(?:ok|reason)\\b`, "u").test(after)
}

function resultEdit(source: string, code: string, start: number, open: number): Edit | undefined {
  const call = argumentsAt(source, code, open)
  if (call === undefined || readsResult(code, start, open)) return undefined
  const after = code.slice(call.end)
  if (valueUsed(code, start) || /^\s*\.then\s*\(/u.test(after)) return { start: call.end, end: call.end, text: okValue }
  return undefined
}

/**
 * 0.13's results: a dialog's `submit` is `run`; a run of
 * `useAction`, `useActionDialog`, `useBulkAction`, `useWorkflow`, `runAction`, `runActionNow` or `app.as(user)` used as a
 * value reads `.value` once `ok`; a run
 * passed on, and a run inside a `try` or followed by `.catch`, are listed.
 */
export function migrateResults(source: string): { source: string; notes: MigrationNote[] } {
  const everyName = appSdkImports(source).flatMap((declaration) => declaration.names)
  const names = everyName.filter((name) => !name.type)
  if (names.length === 0) return { source, notes: [] }
  const readsResults = everyName.some((name) => resultNames.includes(name.name))
  const code = codeOnly(source)
  const edits: Edit[] = []
  const notes: MigrationNote[] = []
  const note = (at: number, message: string) => notes.push({ line: lineAt(source, at), message })
  for (const runner of readsResults ? [] : runners) {
    const hook = names.find((imported) => imported.name === runner.hook)
    if (hook === undefined) continue
    const { states, runs, declared } = runNames(code, hook.alias, runner.method)
    const rename = runner.rename
    if (rename !== undefined)
      for (const run of runs)
        if (run.key !== undefined)
          edits.push({
            start: run.key[0],
            end: run.key[1],
            text: run.name === runner.method ? `${rename}: ${run.name}` : rename,
          })
    const callers = [
      ...states.map((state) => ({ pattern: `${state}\\s*\\.\\s*(${runner.method})`, state: true })),
      ...runs.map((run) => ({ pattern: run.name, state: false })),
    ]
    for (const caller of callers) {
      for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${caller.pattern}\\b(\\s*\\()?`, "gu"))) {
        if (declared.some(([start, end]) => match.index >= start && match.index < end)) continue
        const called = caller.state ? match[2] : match[1]
        if (caller.state && rename !== undefined) {
          const at = match.index + match[0].lastIndexOf(runner.method)
          edits.push({ start: at, end: at + runner.method.length, text: rename })
        }
        if (called === undefined) {
          note(match.index, resultNote)
          continue
        }
        const open = match.index + match[0].length - 1
        if (readsResult(code, match.index, open)) continue
        if (insideTry(code, match.index) || /^\s*\.catch\s*\(/u.test(code.slice(closing(code, open) + 1))) {
          note(match.index, catchNote)
          continue
        }
        const edit = resultEdit(source, code, match.index, open)
        if (edit !== undefined) edits.push(edit)
      }
    }
  }
  for (const runner of names.filter((name) => !readsResults && blockRunners.includes(name.name))) {
    for (const match of code.matchAll(new RegExp(`(?<![\\w$.])${runner.alias}\\s*(?:<[^\\n]*?>)?\\s*\\(`, "gu"))) {
      const open = match.index + match[0].length - 1
      if (readsResult(code, match.index, open)) continue
      if (insideTry(code, match.index) || /^\s*\.catch\s*\(/u.test(code.slice(closing(code, open) + 1))) {
        note(match.index, blockRunNote)
        continue
      }
      const edit = resultEdit(source, code, match.index, open)
      if (edit !== undefined) edits.push(edit)
    }
  }
  if (!readsResults && (names.some((name) => name.name === "defineApp") || /\.as\s*\(/u.test(code))) {
    for (const { from, open } of actorCalls(code)) {
      if (readsResult(code, from, open)) continue
      if (insideTry(code, from) || /^\s*\.catch\s*\(/u.test(code.slice(closing(code, open) + 1))) {
        note(from, throwNote)
        continue
      }
      const edit = resultEdit(source, code, from, open)
      if (edit !== undefined) edits.push(edit)
    }
  }
  return { source: applyEdits(source, edits), notes }
}
