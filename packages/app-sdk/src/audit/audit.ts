import { isApprovalRefusal, RefusalCause } from "../approval/approval-refusal.ts"
import type { CallContext, Page } from "../core/contracts.ts"
import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure } from "../core/errors.ts"
import { AppActionRefusedError } from "../core/refusal.ts"
import { isRecord, isString } from "../core/guards.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import { historyPaths } from "../history/history.ts"
import type { AnyResource } from "../resource/resource.ts"
import { actorsOf, type Actor, type ActorKind } from "../session/actor.ts"
import { tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"

/** How a call ended, as the audit log records it. */
export const AuditOutcome = {
  done: "done",
  refused: "refused",
  failed: "failed",
  awaitingApproval: "awaiting-approval",
  approved: "approved",
  rejected: "rejected",
} as const
export type AuditOutcome = (typeof AuditOutcome)[keyof typeof AuditOutcome]

/** What stands for a secret value in a recorded input. */
export const AuditRedacted = "[redacted]"

/** One thing someone did, or tried to. Entries are never changed or removed once appended. */
export type AuditEntry = {
  readonly id: string
  /** Epoch milliseconds. */
  readonly at: number
  /** Who did it, agent first, then whom it acted for: `actorsOf(session)`. */
  readonly actors: readonly Actor[]
  readonly tenant?: string | undefined
  readonly resource?: string | undefined
  /** A `ResourceAction` (`update`) or an action's id (`orders.refund`). */
  readonly operation: string
  /** What it was, in words: the action's label, "Update · Order 1042". */
  readonly label?: string | undefined
  readonly ids?: readonly string[] | undefined
  /** The input or body, with secret fields replaced by `AuditRedacted`. */
  readonly input?: unknown
  readonly outcome: AuditOutcome
  /** The refusal's reason or the error's message. */
  readonly detail?: string | undefined
  /** The approval it asked for or ran under. */
  readonly approval?: string | undefined
}

/** What `record` takes: the entry without its id and time, and either the session or its actors and tenant. */
export type AuditRecord = Omit<AuditEntry, "id" | "at" | "actors"> & {
  readonly actors?: readonly Actor[] | undefined
  readonly session?: Session | undefined
}

/** Which entries to read; `AuditQuery` adds the page. */
export type AuditFilters = {
  outcome?: AuditOutcome | undefined
  /** Only what people did, or only agents (the first actor). */
  actor?: ActorKind | undefined
  /** Only entries any actor of which has this id. */
  actorId?: string | undefined
  resource?: string | undefined
  tenant?: string | undefined
  /** Matches the operation, label, detail and actors' names. */
  search?: string | undefined
  /** Default 50. */
  size?: number | undefined
}

export type AuditQuery = AuditFilters & {
  /** Default 1. */
  page?: number | undefined
}

/** Where entries go: `memoryAuditSink()`, or a table, a log service, a SIEM. Append-only: it has no update. */
export type AuditSink = {
  append(entry: AuditEntry, context: CallContext): Promise<void>
  /** Newest first; a sink that only writes leaves it out, and the log view says so. */
  list?: ((query: AuditQuery, context: CallContext) => Promise<Page<AuditEntry>>) | undefined
  subscribe?: ((listener: () => void) => () => void) | undefined
}

export type AuditOptions = {
  /** Names its queries: `audit` by default. */
  id?: string | undefined
  /** Default `memoryAuditSink()`. */
  sink?: AuditSink | undefined
  /** Their password and transient fields, and those the schema marks as passwords, are never recorded. */
  resources?: readonly AnyResource[] | undefined
  /** More paths never recorded, in any input: `["card.number", "token"]`. */
  redact?: readonly string[] | undefined
  /** Default `Date.now`. */
  now?: (() => number) | undefined
}

export type Audit = {
  readonly id: string
  readonly options: AuditOptions
  readonly sink: AuditSink
  /** Appends one entry; secret fields are replaced first. Resolves once the sink took it. */
  record(entry: AuditRecord, context?: CallContext): Promise<AuditEntry>
  /** Rejects when the sink can't list. */
  list(query: AuditQuery, context?: CallContext): Promise<Page<AuditEntry>>
  readonly listable: boolean
  /** `input` with the secret paths for `resource` replaced. */
  redact(input: unknown, resource?: string): unknown
  subscribe?: ((listener: () => void) => () => void) | undefined
}

/**
 * How a refusal or failure goes into the log: the refusal's reason, the approval it waits for, or a service error's
 * message. Any other exception records no detail, since its message can name tables or paths.
 */
export function auditOutcomeOf(error: unknown): { outcome: AuditOutcome; approval?: string; detail?: string } {
  if (isApprovalRefusal(error))
    return {
      outcome: error.because === RefusalCause.approvalPending ? AuditOutcome.awaitingApproval : AuditOutcome.rejected,
      approval: error.approval.id,
      ...(error.reason === undefined ? {} : { detail: error.reason }),
    }
  if (error instanceof AppActionRefusedError)
    return { outcome: AuditOutcome.refused, ...(error.reason === undefined ? {} : { detail: error.reason }) }
  if (error instanceof ServiceFailure)
    return {
      outcome: error.error.kind === ServiceErrorKind.forbidden ? AuditOutcome.refused : AuditOutcome.failed,
      detail: error.error.message,
    }
  return { outcome: AuditOutcome.failed }
}

/**
 * Runs `run` and records how it ended: `done`, or the refusal, approval or failure `auditOutcomeOf` reads. With
 * `wait: false` it doesn't wait for the sink (a browser's write); a record that fails never fails the call.
 */
export async function audited<Value>(
  audit: Audit | undefined,
  entry: Omit<AuditRecord, "outcome">,
  run: () => Promise<Value>,
  options: { wait?: boolean } = {},
): Promise<Value> {
  if (!audit) return run()
  const save = async (given: AuditRecord) => {
    const saving = audit.record(given).catch(() => undefined)
    if (options.wait !== false) await saving
  }
  try {
    const value = await run()
    await save({ ...entry, outcome: AuditOutcome.done })
    return value
  } catch (error) {
    await save({ ...entry, ...auditOutcomeOf(error) })
    throw error
  }
}

const lower = (value: string | undefined) => value?.toLocaleLowerCase() ?? ""

function matches(entry: AuditEntry, query: AuditQuery): boolean {
  if (query.outcome !== undefined && entry.outcome !== query.outcome) return false
  if (query.actor !== undefined && entry.actors[0]?.kind !== query.actor) return false
  if (query.actorId !== undefined && !entry.actors.some((actor) => actor.id === query.actorId)) return false
  if (query.resource !== undefined && entry.resource !== query.resource) return false
  if (query.tenant !== undefined && entry.tenant !== query.tenant) return false
  const search = lower(query.search).trim()
  if (search === "") return true
  const words = [
    entry.operation,
    entry.label,
    entry.detail,
    entry.resource,
    ...(entry.ids ?? []),
    ...entry.actors.flatMap((actor) => [actor.id, actor.name]),
  ]
  return words.some((word) => lower(word).includes(search))
}

/** Keeps entries in memory, newest first, frozen: for tests, a demo, or alongside a sink that only writes. */
export function memoryAuditSink(initial: readonly AuditEntry[] = []): AuditSink & { entries(): readonly AuditEntry[] } {
  let entries: readonly AuditEntry[] = initial.map((entry) => Object.freeze(entry))
  const listeners = new Set<() => void>()
  return {
    entries: () => entries,
    append(entry) {
      entries = [Object.freeze(entry), ...entries]
      for (const listener of listeners) listener()
      return Promise.resolve()
    },
    list(query) {
      const size = query.size ?? 50
      const page = query.page ?? 1
      const found = entries.filter((entry) => matches(entry, query))
      const items = found.slice((page - 1) * size, page * size)
      return Promise.resolve({ items, total: found.length, hasMore: page * size < found.length })
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

function replaceAt(value: unknown, path: readonly string[]): unknown {
  const [head, ...rest] = path
  if (head === undefined) return AuditRedacted
  if (Array.isArray(value)) return value.map((item) => replaceAt(item, path))
  if (!isRecord(value) || !(head in value)) return value
  return { ...value, [head]: replaceAt(value[head], rest) }
}

const background = { signal: new AbortController().signal }

/**
 * An append-only log of who did what and when: a person or an agent (with whom it acted for), in which tenant, the
 * resource operation or action, its input with secret fields replaced, and how it ended. `resourceHandler`,
 * `actionHandler`, the `DataLayer`'s actions and writes, and `defineApproval` record into it once given it.
 */
export function defineAudit(options: AuditOptions = {}): Audit {
  const sink = options.sink ?? memoryAuditSink()
  const now = options.now ?? Date.now
  const extra = (options.redact ?? []).map((path) => path.split("."))
  const secrets = new Map<string, readonly (readonly string[])[]>()
  for (const resource of options.resources ?? [])
    secrets.set(
      resource.key,
      [...historyPaths(resource).hidden].map((path) => path.split(".")),
    )

  const redact = (input: unknown, resource?: string) => {
    if (input === undefined || isString(input)) return input
    const paths = [...extra, ...(resource === undefined ? [] : (secrets.get(resource) ?? []))]
    return paths.reduce<unknown>((value, path) => replaceAt(value, path), input)
  }

  return {
    id: options.id ?? "audit",
    options,
    sink,
    redact,
    listable: sink.list !== undefined,
    ...(sink.subscribe ? { subscribe: sink.subscribe } : {}),
    async record(given, context = background) {
      const { session, actors, input, ...rest } = given
      const tenant = rest.tenant ?? tenantOf(session)
      const entry: AuditEntry = {
        ...rest,
        id: idempotencyKey(),
        at: now(),
        actors: actors ?? actorsOf(session),
        ...(tenant === undefined ? {} : { tenant }),
        ...(input === undefined ? {} : { input: redact(input, rest.resource) }),
      }
      await sink.append(entry, context)
      return entry
    },
    list(query, context = background) {
      const list = sink.list
      if (!list) return Promise.reject(new TypeError(`The audit sink of ${options.id ?? "audit"} doesn't list.`))
      return list(query, context)
    },
  }
}
