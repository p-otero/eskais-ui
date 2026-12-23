import { ownText } from "../i18n/current-locale.ts"
import { refusalsEn } from "../i18n/catalog-en-parts.ts"
import type { RestFeedWire } from "../services/rest-wire.ts"
import { assumeType } from "../core/assume.ts"
import { Operation, ResourceAction } from "../core/constants.ts"
import {
  callWith,
  type CallContext,
  type CheckContext,
  type Page,
  type Query,
  type RunOptions,
} from "../core/contracts.ts"
import { isNumber, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { type Decision, type Denial, isAllowed, refusedError, toDecision, unavailableError } from "../core/decision.ts"
import type { DateInput } from "../i18n/fmt.ts"
import { refusalIn, type TextRefusal } from "../i18n/locale.ts"
import type { Resource } from "../resource/resource-types.ts"
import type { Session } from "../session/session.ts"

const english = { refusals: refusalsEn }

/** A public `reply` the record's requester sees, or an internal `note` only the team sees. */
export const ThreadMessageKind = { reply: "reply", note: "note" } as const
export type ThreadMessageKind = (typeof ThreadMessageKind)[keyof typeof ThreadMessageKind]

/** Who wrote a message: the record's `customer`, the `staff` that handles it, or the `system`. */
export const ThreadAuthorRole = { customer: "customer", staff: "staff", system: "system" } as const
export type ThreadAuthorRole = (typeof ThreadAuthorRole)[keyof typeof ThreadAuthorRole]

export type ThreadAuthor = { id: string; name?: string | undefined; role?: ThreadAuthorRole | undefined }

/** One message of a record's conversation. */
export type ThreadMessage = {
  id: string
  kind: ThreadMessageKind
  body: string
  /** A `Date`, epoch milliseconds or an ISO string. */
  at: DateInput
  author?: ThreadAuthor | undefined
}

/** What the composer sends. */
export type ThreadPost = { kind: ThreadMessageKind; body: string }

/** What a post answers: the message, and the record when the post changed it (a reply that reopens a ticket). */
export type ThreadPosted<P> = { message: ThreadMessage; record?: P | undefined }

/** How much of a conversation to read: a page or a cursor, newest first. */
export type ThreadQuery = Pick<Query, "size" | "position">

/**
 * Where a record's messages live: `restThread(…)`, or any object with `list` (newest first, page by page) and
 * `post`. A post that fails with field errors (`body`) shows them under the composer.
 */
export type ThreadSource<P = unknown, Id = unknown> = {
  list(id: Id, query: ThreadQuery, context: CallContext): Promise<Page<ThreadMessage>>
  post(id: Id, input: ThreadPost, context: CallContext): Promise<ThreadPosted<P>>
  /** How the source pages: by page number (default) or by cursor. */
  cursor?: boolean | undefined
  /** Set by `restThread`: how it calls the backend, for `app-sdk openapi`. */
  readonly wire?: RestFeedWire | undefined
}

/** Who may post a kind of message on a record: the record, then the session. */
export type ThreadRule<P> = (
  row: P | undefined,
  session: Session | undefined,
) => boolean | Denial | TextRefusal | Decision

export type ThreadOptions<P, Id> = {
  /** Names the thread: its cache key under the record's, and its catalog texts' `threads.<id>`. */
  id: string
  source: ThreadSource<P, Id>
  /** The kinds the composer offers, in its order. Default both, `reply` first. */
  kinds?: readonly ThreadMessageKind[]
  /** Per kind; a kind without a rule asks the record's `check(ResourceAction.update)`. */
  can?: Partial<Readonly<Record<ThreadMessageKind, ThreadRule<P>>>>
}

/** What a read or a post checks with: the record the rule reads, when it's loaded. */
export type ThreadRunOptions<P> = RunOptions & { row?: P | undefined; notAllowed?: string | undefined }

export type Thread<P, Id, F> = {
  readonly id: string
  readonly options: ThreadOptions<P, Id>
  /** The record's resource: reading asks its `check(ResourceAction.get)`. */
  readonly resource: Resource<P, Id, F>
  readonly kinds: readonly ThreadMessageKind[]
  /** May the session read the conversation: the record's `check(ResourceAction.get, row)`. */
  checkRead(row: P | undefined, context?: CheckContext): Decision
  /** May the session post `kind` on the record: the kind's rule, else the record's `check(ResourceAction.update)`. */
  check(kind: ThreadMessageKind, row: P | undefined, context?: CheckContext): Decision
  /** One page of messages, newest first, after `checkRead`; a refusal rejects with an `ActionRefusedError`. */
  read(id: Id, query: ThreadQuery, options?: ThreadRunOptions<P>): Promise<Page<ThreadMessage>>
  /**
   * Posts after `check(input.kind)`. A refusal, or a body with no text, rejects with an `ActionRefusedError` and
   * sends nothing.
   */
  post(id: Id, input: ThreadPost, options?: ThreadRunOptions<P>): Promise<ThreadPosted<P>>
}

const allKinds = valuesOf(ThreadMessageKind)

/**
 * A conversation under a resource's records: public replies and internal notes, read newest first and posted to the
 * record's own endpoint. The post may answer the record too, and the cached record follows.
 */
export function defineThread<P, Id, F>(resource: Resource<P, Id, F>, options: ThreadOptions<P, Id>): Thread<P, Id, F> {
  const kinds = options.kinds ?? allKinds
  const checkRead = (row: P | undefined, context: CheckContext = {}) => resource.check(ResourceAction.get, row, context)
  const check = (kind: ThreadMessageKind, row: P | undefined, context: CheckContext = {}): Decision => {
    const fallback = context.notAllowed ?? ""
    if (!kinds.includes(kind)) return toDecision(false, fallback)
    const rule = options.can?.[kind]
    if (!rule) return resource.check(ResourceAction.update, row, context)
    return toDecision(refusalIn(rule(row, context.session)), fallback)
  }
  const contextOf = (run: ThreadRunOptions<P>): CheckContext => ({
    session: run.session,
    ...(run.notAllowed === undefined ? {} : { notAllowed: run.notAllowed }),
  })
  return {
    id: options.id,
    options,
    resource,
    kinds,
    checkRead,
    check,
    async read(id, query, run = {}) {
      const allowed = checkRead(run.row, contextOf(run))
      if (!isAllowed(allowed)) throw refusedError(ResourceAction.get, allowed.reason)
      return callWith(run, Operation.query, (context) => options.source.list(id, query, context))
    },
    async post(id, input, run = {}) {
      const allowed = check(input.kind, run.row, contextOf(run))
      if (!isAllowed(allowed)) throw refusedError(input.kind, allowed.reason)
      const body = input.body.trim()
      if (body === "") throw unavailableError(input.kind, ownText(english, "refusals.emptyText"))
      return callWith(run, Operation.mutation, (context) =>
        options.source.post(id, { kind: input.kind, body }, context),
      )
    },
  }
}

const roleWords: Readonly<Record<string, ThreadAuthorRole>> = {
  agent: ThreadAuthorRole.staff,
  admin: ThreadAuthorRole.staff,
  user: ThreadAuthorRole.staff,
  requester: ThreadAuthorRole.customer,
  contact: ThreadAuthorRole.customer,
  client: ThreadAuthorRole.customer,
}

function roleOf(raw: unknown): ThreadAuthorRole | undefined {
  if (!isString(raw)) return undefined
  const word = raw.toLowerCase()
  return isOneOf(valuesOf(ThreadAuthorRole), word) ? word : roleWords[word]
}

function authorOf(raw: Record<string, unknown>): ThreadAuthor | undefined {
  const given = raw.author
  const role = roleOf(raw.authorRole ?? raw.authorType ?? (isRecord(given) ? (given.role ?? given.type) : undefined))
  const name = isRecord(given) ? (given.name ?? given.displayName) : (raw.authorName ?? undefined)
  const id = isRecord(given) ? (given.id ?? given.email) : (given ?? raw.authorId)
  if (!isString(id) && !isNumber(id)) return isString(name) ? { id: name, name, ...(role ? { role } : {}) } : undefined
  return { id: String(id), ...(isString(name) ? { name } : {}), ...(role ? { role } : {}) }
}

function kindOf(raw: Record<string, unknown>): ThreadMessageKind {
  if (isOneOf(allKinds, raw.kind)) return raw.kind
  if (isOneOf(allKinds, raw.type)) return raw.type
  const internal = raw.internal ?? raw.private ?? raw.isInternal
  if (internal === true || raw.visibility === "internal" || raw.visibility === "private") return ThreadMessageKind.note
  return ThreadMessageKind.reply
}

/**
 * Reads the default JSON shape of one message: `{ id, kind | type | internal: true | visibility: "internal", body |
 * text | content, at | createdAt, author: { id, name, role } | "id", authorName, authorRole | authorType }`. Roles
 * besides `customer`, `staff` and `system`: `agent` is `staff`, `requester` and `contact` are `customer`. A message
 * without an id, a text or a readable time is dropped.
 */
export function threadMessageOf(raw: unknown): ThreadMessage | undefined {
  if (!isRecord(raw)) return undefined
  const id = raw.id
  const body = [raw.body, raw.text, raw.content].find(isString)
  const at = [raw.at, raw.createdAt, raw.sentAt].find(
    (value): value is DateInput => value instanceof Date || isString(value) || isNumber(value),
  )
  if ((!isString(id) && !isNumber(id)) || body === undefined || at === undefined) return undefined
  if (Number.isNaN(new Date(at).getTime())) return undefined
  const author = authorOf(raw)
  return { id: String(id), kind: kindOf(raw), body, at, ...(author ? { author } : {}) }
}

/**
 * Reads a post's answer: `{ message, <record> }` (the record under `recordKey`, default `record`), or the message
 * alone. `undefined` when no message is readable.
 */
export function threadPostedOf<P>(
  raw: unknown,
  options: { map?: (raw: unknown) => ThreadMessage | undefined; recordKey?: string } = {},
): ThreadPosted<P> | undefined {
  const map = options.map ?? threadMessageOf
  if (isRecord(raw) && isRecord(raw.message)) {
    const message = map(raw.message)
    if (!message) return undefined
    const record = raw[options.recordKey ?? "record"]
    // Workaround: the backend promises the record it sends is one of the resource's; nothing here can check it.
    return { message, ...(isRecord(record) ? { record: assumeType<P>(record) } : {}) }
  }
  const message = map(raw)
  return message ? { message } : undefined
}
