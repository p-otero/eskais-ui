import { isString } from "../core/guards.ts"
import {
  appSdkImports,
  importsAppSdk,
  insertAfterImports,
  applyEdits,
  argumentsAt,
  argumentSpans,
  codeOnly,
  lineAt,
  rewriteImports,
  rootEntry,
  usesName,
  type Edit,
  type MigrationNote,
} from "./migrate-source.ts"

type Added = { name: string; entry: string; type: boolean; alias?: string }
type CallRewrite = (
  args: readonly string[],
  negated: boolean,
  before: string,
) => { text: string; adds: readonly Added[]; negates?: boolean; back?: number; note?: string } | string

const value = (name: string): Added => ({ name, entry: rootEntry, type: false })
const typeOf = (name: string): Added => ({ name, entry: rootEntry, type: true })

const decisionKind = value("DecisionKind")
const refusalKind = value("RefusalKind")
const refusedError = value("ActionRefusedError")
const decisionOf = value("decisionOf")
const visualMatrix: Added = { name: "visualMatrix", entry: `${rootEntry}/testing`, type: false }
// Spec: the expectations 0.12's helpers made are Vitest's `expect`, imported where the file doesn't have one.
const expectOf: Added = { name: "expect", entry: "vitest", type: false }

function reportingMatrix(code: string, at: number, open: number, end: number): Edit[] {
  const first = code.slice(open + 1).search(/\S/u) + open + 1
  if (code[first] === "{") return [{ start: at, end: first + 1, text: "visualMatrix({ assert: false," }]
  return [
    { start: at, end: open + 1, text: "visualMatrix({ ...(" },
    { start: end - 1, end, text: "), assert: false })" },
  ]
}

/** Spec: section 6.2 and 6.3 of the 0.13 RFC, the names that keep their meaning under another one. */
const renamed: Readonly<Record<string, Added>> = {
  Allowed: typeOf("DecisionAnswer"),
  Refusal: typeOf("DeniedDecision"),
  ActionRefusalDetail: typeOf("Decision"),
  AgentRefusal: typeOf("Decision"),
  toAllowed: value("toDecision"),
  firstRefusal: value("combine"),
  AppActionRefusedError: refusedError,
  ApprovalRefusedError: refusedError,
  agentRefusalOf: decisionOf,
  approvalRefusalOf: decisionOf,
  Feedback: value("FeedbackPlace"),
  failedTarget: value("failedRows"),
  ActionFormSubmit: { name: "ActionFormResult", entry: `${rootEntry}/react`, type: true },
  ActionTargetKind: value("TargetKind"),
  ResourceScreen: value("ScreenKind"),
}

const reasonHelper = "decisionReason"

function reasonHelperText(typed: boolean) {
  const signature = typed ? "decision: Decision): string | undefined" : "decision)"
  return `\n\nfunction ${reasonHelper}(${signature} {\n  return decision.kind === DecisionKind.allowed ? undefined : decision.reason\n}`
}

const simpleChain = /^[A-Za-z_$][\w$]*(?:(?:\?\.|\.)[A-Za-z_$][\w$]*|\[\d+\]|!)*$/u
const denied = (code: string, reason: string) =>
  `{ kind: DecisionKind.denied, code: RefusalKind.${code}, reason: ${reason} }`

function refusalError(code: string, args: readonly string[]) {
  const [action = '""', reason = '""', ...rest] = args
  return {
    text: `new ActionRefusedError(${[action, denied(code, reason), ...rest].join(", ")})`,
    adds: [refusedError, decisionKind, refusalKind],
  }
}

const agentCodes: Readonly<Record<string, string>> = {
  refused: "RefusalKind.refused",
  unavailable: "RefusalKind.unavailable",
  declined: "RefusalKind.declined",
}

const MatchKey = { code: "code", reason: "reason", action: "action" } as const

function agentMatch(match: string | undefined): string | undefined {
  if (match === undefined) return ""
  const body = /^\{([^{}]*)\}$/u.exec(match.trim())?.[1]
  if (body === undefined) return undefined
  const fields: string[] = []
  for (const part of body
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "")) {
    const [key = "", ...rest] = part.split(":")
    const given = rest.join(":").trim()
    if (key.trim() === MatchKey.code) {
      const code = /^(?:AgentRefusalKind\.|["'])(\w+)["']?$/u.exec(given)?.[1] ?? ""
      const mapped = agentCodes[code]
      if (mapped === undefined) return undefined
      fields.push(`code: ${mapped}`)
    } else if (key.trim() === MatchKey.reason) fields.push(`reason: expect.stringContaining(${given})`)
    else if (key.trim() !== MatchKey.action) return undefined
  }
  return fields.map((field) => `, ${field}`).join("")
}

const steps = (agent: string, given: string) => `(await ${agent}.act({ steps: [${given}].flat() }))`

const toDecision = value("toDecision")

const calls: Readonly<Record<string, CallRewrite>> = {
  refuse: ([reason = '""']) => ({ text: `(${denied("refused", reason)})`, adds: [decisionKind, refusalKind] }),
  isRefusal: ([given = ""], negated) =>
    simpleChain.test(given)
      ? {
          text: `${given}.kind ${negated ? "===" : "!=="} DecisionKind.allowed`,
          adds: [decisionKind],
          negates: negated,
        }
      : {
          text: `(decisionOf(${given})?.kind ?? DecisionKind.allowed) ${negated ? "===" : "!=="} DecisionKind.allowed`,
          adds: [decisionOf, decisionKind],
          negates: negated,
        },
  refusalReason: ([given = ""]) =>
    simpleChain.test(given)
      ? { text: `(${given}.kind === DecisionKind.allowed ? undefined : ${given}.reason)`, adds: [decisionKind] }
      : { text: `${reasonHelper}(${given})`, adds: [decisionKind, typeOf("Decision")] },
  unavailableError: (args) => refusalError("unavailable", args),
  refusedError: (args) => refusalError("refused", args),
  isApprovalRefusal: ([given = ""], negated) => ({
    text: `decisionOf(${given})?.kind ${negated ? "!==" : "==="} DecisionKind.needsApproval`,
    adds: [decisionOf, decisionKind],
    negates: negated,
    note: "isApprovalRefusal is gone: a call waiting for a person comes back from `run` as `ActionFailure.pending`, its reason in `message`.",
  }),
  fsBaselines: ([folder = '""']) => ({ text: folder, adds: [] }),
  appearanceVariants: ([axes = "{}"], _negated, before) => {
    const key = /\bvariants\s*:\s*$/u.exec(before)
    if (key === null) return "appearanceVariants is `visualMatrix`'s `appearance` axes: pass them as `appearance`."
    return { text: `appearance: ${axes}`, adds: [], back: key[0].length }
  },
  expectAgentAllowed: ([agent = "", given = ""]) => ({
    text: `${agent}.act({ steps: [${given}].flat() }).then((result) => {\n  expect(result.ok).toBe(true)\n  return result\n})`,
    adds: [expectOf],
  }),
  expectAgentRefused: ([agent = "", given = "", match]) => {
    const fields = agentMatch(match)
    if (fields === undefined)
      return "expectAgentRefused's match: read the step with `decisionOf(result.error)` and match its `code` and `reason`."
    return {
      text: `expect(decisionOf(${steps(agent, given)}.error)).toMatchObject({ kind: DecisionKind.denied${fields} })`,
      adds: [decisionOf, decisionKind, refusalKind, expectOf],
    }
  },
  expectAgentNeedsApproval: ([agent = "", given = "", options]) =>
    options !== undefined && /\bgate\b/u.test(options)
      ? "expectAgentNeedsApproval with a gate: approvals are the backend's; have the test backend answer 202 and expect `ActionFailure.pending`."
      : {
          text: `expect(decisionOf(${steps(agent, given)}.error)).toMatchObject({ kind: DecisionKind.needsApproval })`,
          adds: [decisionOf, decisionKind, expectOf],
        },
}

const members: Readonly<Record<string, { text: string; adds: readonly Added[] } | string>> = {
  "AgentRefusalKind.refused": { text: "RefusalKind.refused", adds: [refusalKind] },
  "AgentRefusalKind.unavailable": { text: "RefusalKind.unavailable", adds: [refusalKind] },
  "AgentRefusalKind.declined": { text: "RefusalKind.declined", adds: [refusalKind] },
  "AgentRefusalKind.needsPerson": { text: "DecisionKind.needsApproval", adds: [decisionKind] },
  "AgentRefusalKind.disallowed":
    "AgentRefusalKind.disallowed is gone: a step the bridge's `allow` refuses isn't the app's decision.",
  "RefusalCause.approvalPending":
    "RefusalCause.approvalPending is a `run` result with `reason: ActionFailure.pending`.",
  "RefusalCause.approvalRejected":
    "RefusalCause.approvalRejected is the backend's 403 after the approval, a `denied` decision with its sentence.",
}

/** Spec: section 6.3 of the 0.13 RFC, the names 0.13 removes or keeps internal. */
const removed: Readonly<Record<string, string>> = {
  expectAgentCanSee: "expectAgentCanSee is gone: name every control, and `appTools(app)` lists what the agent sees.",
  agentApprovalGate: "agentApprovalGate is gone: approvals are the backend's, a 202 the test backend answers.",
  findAgentEntry: "findAgentEntry is gone: `appTools` replaces it.",
  readAgentSnapshot: "readAgentSnapshot is gone: `appTools` replaces it.",
  runAgentSteps: "runAgentSteps is gone: call `agent.act({ steps })`.",
  AgentExpectationError: "AgentExpectationError is gone: the expectations are `expect(decisionOf(result.error))`.",
  AgentDriver: "AgentDriver is gone: `appTools` replaces it.",
  pendingRefusal:
    "pendingRefusal is gone: a `run` of your own throws `new PendingError(reason)` for a call that waits.",
  rejectedRefusal: "rejectedRefusal is internal: a rejection is `denied` with `RefusalKind.declined`.",
  RefusalCause: "RefusalCause is gone: read `error.decision`.",
  createControllerTestHost: "createControllerTestHost is internal: use `createE2E`.",
  createBrowserSuite: "createBrowserSuite is internal: use `createE2E`.",
  browserHarness: "browserHarness is internal: use `createE2E`.",
  formatReport: "formatReport is internal: `createE2E` and `visualMatrix` report and fail on their own.",
  assertReportOk: "assertReportOk is internal: `createE2E` and `visualMatrix` fail on their own.",
  pageAgent: "pageAgent is internal: call the page's WebMCP tools and read a failed step with `decisionOf`.",
  provideModelContext: "provideModelContext is internal.",
  comparePng: "comparePng is internal: `visualMatrix` compares.",
  bytesEqual: "bytesEqual is internal: `visualMatrix` compares.",
  PngDiffKind: "PngDiffKind is internal: read `visualMatrix`'s report.",
  CommandRunOptions: "CommandRunOptions is gone: a command is an action, run it as `app.as(user).run(command)`.",
  betterAuthStoreSession:
    "betterAuthStoreSession is gone: pass `betterAuthUser(store.get().data, Permission, options)` as `DataLayer`'s `user`.",
  useBetterAuthSession:
    "useBetterAuthSession is `useBetterAuthUser(authClient.useSession(), Permission, options)`: pass it as `DataLayer`'s `user`.",
  FeedbackRegion:
    "FeedbackRegion is a component of Eskais UI: import it from `@/components/ui/resource-feedback` (item `resource-actions`). An app without the registry draws what `useFeedback()` from `@eskais/app-sdk/react` returns.",
  executeAction:
    "executeAction is internal: run it as `app.as(user).run(action, { on, input })`, with the app's audit; `{ check: false }` for a seed or a script.",
}

const unlocalizedLookup =
  "lookup with no locale reads the app's language, and 0.13 loads the package's English words only with what shows text: a package key may be `undefined` here. Pass the locale: `lookup(useDataLayer().locale, key)`."

const callNames = Object.keys(calls)
const reference = (text: string) => `(?<![\\w$.])${text.replaceAll(".", "\\.").replaceAll("$", "\\$")}`
const namespaceImport = /\bimport\s+\*\s+as\s+([\w$]+)\s+from\s*["']@eskais\/app-sdk(?:\/[\w/-]+)?["']/gu
const memberNames = Object.keys(members)

function boundElsewhere(code: string, declarations: readonly { start: number; end: number }[]): Set<string> {
  const outside = declarations.reduceRight(
    (text, declaration) => text.slice(0, declaration.start) + text.slice(declaration.end),
    code,
  )
  const names = new Set<string>()
  for (const match of outside.matchAll(/\bimport\s+(?:type\s+)?\{([^}]*)\}/gu)) {
    for (const part of (match[1] ?? "").split(",")) {
      const name = /(?:\bas\s+)?([\w$]+)\s*$/u.exec(part.trim())?.[1]
      if (name !== undefined) names.add(name)
    }
  }
  for (const match of outside.matchAll(/\b(?:const|let|var|function|class)\s+([\w$]+)/gu)) names.add(match[1] ?? "")
  return names
}

function negatedBefore(code: string, at: number): number | undefined {
  let index = at - 1
  while (index >= 0 && code[index] === " ") index -= 1
  return code[index] === "!" && code[index - 1] !== "!" ? index : undefined
}

const vitestImport = /^import\s*\{([^}]*)\}\s*from\s*["']vitest["']/mu

function withExpect(source: string): string {
  const found = vitestImport.exec(source)
  if (found === null) return insertAfterImports(source, `\nimport { expect } from "vitest"`)
  const open = found.index + found[0].indexOf("{") + 1
  return `${source.slice(0, open)} expect,${source.slice(open)}`
}

/** The 0.13 decision and testing names (RFC 6.2, 6.3) in a file that imports App SDK; `typed` for TypeScript. */
export function migrateNames(source: string, typed = true): { source: string; notes: MigrationNote[] } {
  const declarations = appSdkImports(source)
  if (!importsAppSdk(source)) return { source, notes: [] }
  // Spec: an old name is read by what it's imported as (`isRefusal as denied`) or through a namespace (`sdk.isRefusal`);
  // `ActionRefusedError as AppActionRefusedError` is 0.13's own alias, and `AppActionRefusedError` 0.12's name.
  const code = codeOnly(source)
  const namespaces = [...source.matchAll(namespaceImport)]
    .filter((match) => code.startsWith("import", match.index))
    .map((match) => match[1] ?? "")
  const localsOf = new Map<string, string[]>()
  for (const declaration of declarations)
    for (const name of declaration.names) localsOf.set(name.name, [...(localsOf.get(name.name) ?? []), name.alias])
  const imported = new Set(localsOf.keys())
  const referencesTo = (name: string): string[] => [
    ...new Set(localsOf.get(name) ?? []),
    ...namespaces.map((space) => `${space}.${name}`),
  ]
  const edits: Edit[] = []
  const notes: MigrationNote[] = []
  const adds: Added[] = []
  const dropped = new Set<string>()
  const importRanges = declarations.map((declaration) => [declaration.start, declaration.end] as const)
  const inImport = (at: number) => importRanges.some(([start, end]) => at >= start && at < end)
  const note = (at: number, message: string) => notes.push({ line: lineAt(source, at), message })
  const clashes = boundElsewhere(code, declarations).has(refusedError.name)
  const errorName = clashes ? "AppActionRefusedError" : refusedError.name
  const named = (text: string) => (clashes ? text.replaceAll(/\bActionRefusedError\b/gu, errorName) : text)
  const aliased = (added: Added): Added =>
    clashes && added.name === refusedError.name ? { ...added, alias: errorName } : added

  for (const match of code.matchAll(/\bnew\s+AppActionRefusedError\s*\(/gu)) {
    if (!imported.has("AppActionRefusedError")) break
    const open = match.index + match[0].length - 1
    const parsed = argumentsAt(source, code, open)
    if (parsed === undefined) continue
    const [action = '""', kind = '"refused"', text = '""', reason] = parsed.args
    const decision = `{ kind: DecisionKind.denied, code: ${kind}, reason: ${reason === undefined ? text : `${reason} ?? ${text}`} }`
    edits.push({ start: match.index, end: parsed.end, text: `new ${errorName}(${action}, ${decision})` })
    adds.push(aliased(refusedError), decisionKind)
  }

  if (imported.has("runVisualMatrix")) {
    dropped.add("runVisualMatrix")
    for (const match of code.matchAll(/(?<![\w$.])runVisualMatrix\s*\(/gu)) {
      const open = match.index + match[0].length - 1
      const parsed = argumentsAt(source, code, open)
      if (parsed === undefined) continue
      edits.push(...reportingMatrix(code, match.index, open, parsed.end))
      adds.push(visualMatrix)
    }
  }

  for (const name of callNames) {
    const rewrite = calls[name]
    if (rewrite === undefined) continue
    for (const local of referencesTo(name)) {
      if (!local.includes(".")) dropped.add(local)
      for (const match of code.matchAll(new RegExp(`${reference(local)}\\b`, "gu"))) {
        if (inImport(match.index)) continue
        const open = match.index + local.length
        const parsed = code[open] === "(" ? argumentsAt(source, code, open) : undefined
        if (parsed === undefined) {
          if (name === "refusalReason") {
            edits.push({ start: match.index, end: open, text: reasonHelper })
            adds.push(decisionKind, typeOf("Decision"))
            continue
          }
          note(
            match.index,
            /\btypeof\s+$/u.test(code.slice(0, match.index))
              ? `${name} is gone: name the type this \`typeof\` read.`
              : `${name} passed as a value: call it, then migrate again.`,
          )
          dropped.delete(local)
          continue
        }
        const bang = negatedBefore(code, match.index)
        const result = rewrite(parsed.args, bang !== undefined, code.slice(0, match.index))
        if (isString(result)) {
          note(match.index, result)
          dropped.delete(local)
          continue
        }
        const start = result.negates === true && bang !== undefined ? bang : match.index - (result.back ?? 0)
        edits.push({ start, end: parsed.end, text: named(result.text) })
        adds.push(...result.adds.map(aliased))
        if (result.note !== undefined) note(match.index, result.note)
      }
    }
  }
  for (const member of memberNames) {
    const [owner = "", field = ""] = member.split(".")
    for (const local of referencesTo(owner)) {
      const written = `${local}.${field}`
      for (const match of code.matchAll(new RegExp(`${reference(written)}\\b`, "gu"))) {
        if (edits.some((edit) => match.index >= edit.start && match.index < edit.end)) continue
        const rewrite = members[member]
        if (isString(rewrite) || rewrite === undefined) {
          note(match.index, rewrite ?? member)
          continue
        }
        edits.push({ start: match.index, end: match.index + written.length, text: rewrite.text })
        adds.push(...rewrite.adds)
      }
    }
  }
  for (const local of referencesTo("firstRefusal"))
    for (const match of code.matchAll(new RegExp(`${reference(local)}\\s*\\(`, "gu"))) {
      if (inImport(match.index)) continue
      for (const [start, end] of argumentSpans(code, match.index + match[0].length - 1)) {
        if (/^(?:[\w$]+\.)?(?:toAllowed|toDecision)\s*\(/u.test(code.slice(start, end))) continue
        edits.push({ start, end: start, text: "toDecision(" }, { start: end, end, text: ', "")' })
        adds.push(toDecision)
      }
    }
  for (const [name, to] of Object.entries(renamed)) {
    for (const local of referencesTo(name)) {
      const spaced = local.includes(".")
      const target = aliased(to)
      if (!spaced) {
        dropped.add(local)
        adds.push(local === name ? target : { ...target, alias: local })
      }
      const text = spaced
        ? `${local.slice(0, local.indexOf("."))}.${to.name}`
        : local === name
          ? (target.alias ?? target.name)
          : local
      for (const match of code.matchAll(new RegExp(`${reference(local)}(?![\\w$])`, "gu"))) {
        if (inImport(match.index) || text === local) continue
        if (edits.some((edit) => match.index >= edit.start && match.index < edit.end)) continue
        edits.push({ start: match.index, end: match.index + local.length, text })
      }
    }
  }
  for (const local of referencesTo("lookup"))
    for (const match of code.matchAll(new RegExp(`${reference(local)}\\s*\\(\\s*undefined\\s*,`, "gu")))
      note(match.index, unlocalizedLookup)
  for (const [name, message] of Object.entries(removed)) {
    for (const local of referencesTo(name)) {
      for (const match of code.matchAll(new RegExp(`${reference(local)}(?![\\w$])`, "gu"))) {
        if (!inImport(match.index)) note(match.index, message)
      }
    }
  }
  const helped = applyEdits(source, edits)
  const rewritten =
    usesName(helped, reasonHelper) && !new RegExp(`function ${reasonHelper}\\b`, "u").test(helped)
      ? insertAfterImports(helped, reasonHelperText(typed))
      : helped
  const aliases = new Set(adds.flatMap((name) => (name.alias === undefined ? [] : [name.alias])))
  const unused = new Set(
    [...dropped, ...referencesTo("AgentRefusalKind").filter((name) => !name.includes("."))].filter(
      (name) => aliases.has(name) || !usesName(rewritten, name),
    ),
  )
  const kept = adds.filter((name) => name !== expectOf && usesName(rewritten, name.alias ?? name.name))
  const expecting =
    adds.includes(expectOf) && !boundElsewhere(code, declarations).has(expectOf.name)
      ? withExpect(rewritten)
      : rewritten
  if (unused.size === 0 && kept.length === 0) return { source: expecting, notes }
  return { source: rewriteImports(expecting, unused, kept), notes }
}
