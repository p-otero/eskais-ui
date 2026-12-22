import { dataPathsOf } from "../field/field-said.ts"
import { PendingError, UnreadableAnswerError } from "../core/decision.ts"
import type { CallContext, Page } from "../core/contracts.ts"
import { DecisionKind, RefusalKind, ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure } from "../core/errors.ts"
import { ActionRefusedError } from "../core/decision.ts"
import { isRecord, isString } from "../core/guards.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import { secretPaths } from "../history/history.ts"
import type { AnyResource } from "../resource/resource.ts"
import { actorsOf, type Actor, type ActorKind } from "../session/actor.ts"
import { inTenant, tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"

/** How a call ended, as the audit log records it. */
export const AuditOutcome = {
  done: "done",
  refused: "refused",
  failed: "failed",
  // Spec: a 202: the backend took it, and a person decides it later.
  pending: "pending",
  // Spec: a person said no to an agent's step.
  rejected: "rejected",
} as const
export type AuditOutcome = (typeof AuditOutcome)[keyof typeof AuditOutcome]

/** What stands for a secret value in a recorded input. */
export const auditRedacted = "[redacted]"

/** One thing someone did, or tried to. Entries are never changed or removed once appended. */
export type AuditEntry = {
  readonly id: string
  /** An ISO instant. */
  readonly at: string
  /** Who did it, agent first, then whom it acted for: `actorsOf(session)`. */
  readonly actors: readonly Actor[]
  readonly tenant?: string | undefined
  readonly resource?: string | undefined
  /** A `ResourceAction` (`update`) or an action's id (`orders.refund`). */
  readonly operation: string
  /** What it was, in words: the action's label, "Update · Order 1042". */
  readonly label?: string | undefined
  readonly ids?: readonly string[] | undefined
  /** The input or body, with secret fields replaced by `auditRedacted`. */
  readonly input?: unknown
  readonly outcome: AuditOutcome
  /** A run that skipped the checks: `run(action, { check: false })`, for a script or a seed. */
  readonly unchecked?: boolean | undefined
  /** The refusal's reason or the error's message. */
  readonly detail?: string | undefined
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
  /**
   * Newest first, only the entries of `context.session`'s tenant; a sink that only writes leaves it out, and the log
   * view says so.
   */
  list?: ((query: AuditQuery, context: CallContext) => Promise<Page<AuditEntry>>) | undefined
  subscribe?: ((listener: () => void) => () => void) | undefined
}

export type AuditOptions = {
  /** Names its queries: `audit` by default. */
  id?: string | undefined
  /** Default `memoryAuditSink()`. */
  sink?: AuditSink | undefined
  /** Their password and transient fields, those the schema marks as passwords and their `data` are never recorded. */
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
  /** Runs `call` and records how it ended: `audited`'s, which takes an app without a log too. */
  run<Value>(
    entry: Omit<AuditRecord, "outcome">,
    call: () => Promise<Value>,
    options?: { wait?: boolean },
  ): Promise<Value>
  /** Rejects when the sink can't list. */
  list(query: AuditQuery, context?: CallContext): Promise<Page<AuditEntry>>
  readonly listable: boolean
  /** `input` with the secret paths for `resource` replaced. */
  redact(input: unknown, resource?: string): unknown
  subscribe?: ((listener: () => void) => () => void) | undefined
}

/**
 * How a refusal or failure goes into the log: the refusal's reason, the backend's pending answer, or a service error's
 * message. Any other exception records no detail, since its message can name tables or paths.
 */
export function auditOutcomeOf(error: unknown): { outcome: AuditOutcome; detail?: string } {
  if (error instanceof PendingError)
    return { outcome: AuditOutcome.pending, ...(error.message === "" ? {} : { detail: error.message }) }
  // Spec: the backend did it; the detail says which fields of its answer `returns` couldn't read.
  if (error instanceof UnreadableAnswerError) return { outcome: AuditOutcome.done, detail: error.message }
  if (error instanceof ActionRefusedError && error.decision.kind === DecisionKind.denied) {
    const { code, reason } = error.decision
    const outcome = code === RefusalKind.declined ? AuditOutcome.rejected : AuditOutcome.refused
    return { outcome, ...(reason === "" ? {} : { detail: reason }) }
  }
  if (error instanceof ServiceFailure)
    return {
      outcome: error.error.kind === ServiceErrorKind.forbidden ? AuditOutcome.refused : AuditOutcome.failed,
      detail: error.error.message,
    }
  return { outcome: AuditOutcome.failed }
}

const lower = (value: string | undefined) => value?.toLocaleLowerCase() ?? ""

function matches(entry: AuditEntry, query: AuditQuery): boolean {
  if (query.outcome !== undefined && entry.outcome !== query.outcome) return false
  if (query.actor !== undefined && entry.actors[0]?.kind !== query.actor) return false
  if (query.actorId !== undefined && !entry.actors.some((actor) => actor.id === query.actorId)) return false
  if (query.resource !== undefined && entry.resource !== query.resource) return false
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
    list(query, { session }) {
      const size = query.size ?? 50
      const page = query.page ?? 1
      const found = entries.filter((entry) => inTenant(session, entry.tenant) && matches(entry, query))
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
  if (head === undefined) return auditRedacted
  if (Array.isArray(value)) return value.map((item) => replaceAt(item, path))
  if (!isRecord(value) || !(head in value)) return value
  return { ...value, [head]: replaceAt(value[head], rest) }
}

const background = { signal: new AbortController().signal }

/**
 * An append-only log of who did what and when: a person or an agent (with whom it acted for), in which tenant, the
 * resource operation or action, its input with secret fields replaced, and how it ended. The `DataLayer`'s actions and
 * writes record into it once given it.
 */
export function defineAudit(options: AuditOptions = {}): Audit {
  const sink = options.sink ?? memoryAuditSink()
  const now = options.now ?? Date.now
  const extra = (options.redact ?? []).map((path) => path.split("."))
  const secrets = new Map<string, readonly (readonly string[])[]>()
  for (const resource of options.resources ?? [])
    secrets.set(
      resource.key,
      [...secretPaths(resource), ...dataPathsOf(resource.fields ?? {}, resource.idField)].map((path) =>
        path.split("."),
      ),
    )

  const redact = (input: unknown, resource?: string) => {
    if (input === undefined || isString(input)) return input
    const paths = [...extra, ...(resource === undefined ? [] : (secrets.get(resource) ?? []))]
    return paths.reduce<unknown>((value, path) => replaceAt(value, path), input)
  }

  async function record(given: AuditRecord, context: CallContext = background): Promise<AuditEntry> {
    const { session, actors, input, ...rest } = given
    const tenant = rest.tenant ?? tenantOf(session)
    const entry: AuditEntry = {
      ...rest,
      id: idempotencyKey(),
      at: new Date(now()).toISOString(),
      actors: actors ?? actorsOf(session),
      ...(tenant === undefined ? {} : { tenant }),
      ...(input === undefined ? {} : { input: redact(input, rest.resource) }),
    }
    await sink.append(entry, context)
    return entry
  }

  return {
    id: options.id ?? "audit",
    options,
    sink,
    redact,
    listable: sink.list !== undefined,
    ...(sink.subscribe ? { subscribe: sink.subscribe } : {}),
    record,
    async run(entry, call, { wait = true } = {}) {
      const save = async (given: AuditRecord) => {
        const saving = record(given).catch(() => undefined)
        if (wait) await saving
      }
      try {
        const value = await call()
        await save({ ...entry, outcome: AuditOutcome.done })
        return value
      } catch (error) {
        await save({ ...entry, ...auditOutcomeOf(error) })
        throw error
      }
    },
    list(query, context = background) {
      const list = sink.list
      if (!list) return Promise.reject(new TypeError(`The audit sink of ${options.id ?? "audit"} doesn't list.`))
      return list(query, context)
    },
  }
}
