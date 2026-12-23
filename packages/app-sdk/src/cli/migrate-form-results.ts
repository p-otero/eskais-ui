import {
  appSdkImports,
  applyEdits,
  codeOnly,
  lineAt,
  rewriteImports,
  usesName,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

type Compared = (subject: string, dot: string) => string

const comparisons: Readonly<Record<string, { same: Compared; other: Compared }>> = {
  done: {
    same: (subject, dot) => `(${subject}${dot}ok && ${subject}${dot}partial === undefined)`,
    other: (subject, dot) => `(!${subject}${dot}ok || ${subject}${dot}partial !== undefined)`,
  },
  failed: {
    same: (subject, dot) => `(${subject}${dot}ok === false && ${subject}${dot}partial === undefined)`,
    other: (subject, dot) => `(${subject}${dot}ok !== false || ${subject}${dot}partial !== undefined)`,
  },
  partial: {
    same: (subject, dot) => `${subject}${dot}partial !== undefined`,
    other: (subject, dot) => `${subject}${dot}partial === undefined`,
  },
}

const subject = String.raw`[A-Za-z_$][\w$]*(?:(?:\?\.|\.)[A-Za-z_$][\w$]*|\[\d+\]|!)*?`

const outcomeNote =
  "`FormOutcome` is gone: a form's submit resolves `run`'s result, `{ ok: true, value, message, partial }` or `{ ok: false, reason, fields, root, partial }`, and a success's `result` is its `value`."

/** Spec: a form's submit resolves `run`'s result in 0.13, so a 0.12 `outcome` comparison reads `ok` and `partial`. */
export function migrateFormResults(source: string): { source: string; notes: MigrationNote[] } {
  const outcome = appSdkImports(source)
    .flatMap((declaration) => declaration.names)
    .find((name) => name.name === "FormOutcome")
  if (outcome === undefined) return { source, notes: [] }
  const code = codeOnly(source)
  const edits: Edit[] = []
  const pattern = new RegExp(
    `(?<![\\w$.])(${subject})(\\?)?\\.outcome\\s*(===|!==)\\s*${outcome.alias}\\.(done|failed|partial)\\b`,
    "gu",
  )
  for (const match of code.matchAll(pattern)) {
    const [whole, written = "", optional, operator, kind = ""] = match
    const compared = comparisons[kind]
    if (compared === undefined) continue
    const dot = optional === undefined ? "." : "?."
    const text = (operator === "===" ? compared.same : compared.other)(written, dot)
    edits.push({ start: match.index, end: match.index + whole.length, text })
  }
  const rewritten = applyEdits(source, edits)
  const left = usesName(rewritten, outcome.alias)
  const first = code.search(new RegExp(`(?<![\\w$.])${outcome.alias}\\.`, "u"))
  const notes = first === -1 ? [] : [{ line: lineAt(source, first), message: outcomeNote }]
  if (left) return { source: rewritten, notes }
  return { source: rewriteImports(rewritten, new Set([outcome.alias]), []), notes }
}
