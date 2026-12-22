import { dataPathsOf } from "../field/field-said.ts"
import type { Fields } from "../field/field.ts"
import type { RestFeedWire } from "../services/rest-wire.ts"
import { assumeType } from "../core/assume.ts"
import { FieldKind, FormStage, JsonFormat, Operation, ResourceAction } from "../core/constants.ts"
import { callWith, type CallContext, type Page, type Query, type RunOptions } from "../core/contracts.ts"
import { isNumber, isOneOf, isRecord, isString, isText, valuesOf } from "../core/guards.ts"
import { timeOf } from "../core/instant.ts"
import { isAllowed, refusedError } from "../core/decision.ts"
import { ownText } from "../i18n/current-locale.ts"
import { refusalsEn } from "../i18n/catalog-en-parts.ts"
import type { DateInput } from "../i18n/fmt.ts"
import { showsTo, type CanContext } from "../permissions/permissions.ts"
import type { AnyResource, Resource } from "../resource/resource-types.ts"
import type { SchemaProperty } from "../resource/schema.ts"
import type { Session } from "../session/session.ts"

const english = { refusals: refusalsEn }

/** What a revision did to the record. */
export const RevisionKind = { created: "created", updated: "updated", removed: "removed" } as const
export type RevisionKind = (typeof RevisionKind)[keyof typeof RevisionKind]

/** Who made a revision: the backend's user id, and the name to show when it sends one. */
export type RevisionActor = { id: string; name?: string | undefined }

/** One field a revision changed, as a change-log backend records it. `path` is dotted: `address.city`. */
export type RevisionChange = { path: string; before?: unknown; after?: unknown }

/**
 * One revision of a record, as a history source returns it: the whole record after it (`snapshot`) or the fields it
 * changed (`changes`). A `snapshot` of `null` is a record that was removed. One that says what was done (`action`)
 * needs neither, and may sit among the others.
 */
export type Revision<T = unknown> = {
  /** The backend's revision id or number. */
  id?: string | number | undefined
  /** A `Date`, epoch milliseconds or an ISO string. */
  at: DateInput
  actor?: RevisionActor | undefined
  /** Default `created` for a record's first revision, `removed` for a `null` snapshot, `updated` otherwise. */
  kind?: RevisionKind | undefined
  /**
   * What was done, when it was an action: one of the resource's (`orders.approve` or `approve`) or the backend's own
   * name for it (`approved`). Worded by the catalog's `resources.<resource>.did.<action>`: "approved it".
   */
  action?: string | undefined
  /** The stage it was done in, when the backend has stages. Worded by the catalog's `resources.<resource>.steps.<step>`. */
  step?: string | undefined
  /** The backend's own words for it, said after the person's name ("cancelled shipment 7"), when the catalog has none. */
  message?: string | undefined
  /** What the person wrote with it: a rejection's comment, why a price changed. */
  reason?: string | undefined
  snapshot?: T | null | undefined
  changes?: readonly RevisionChange[] | undefined
}

/** How much of a record's history to read: a page or a cursor, as lists read. */
export type HistoryQuery = Pick<Query, "size" | "position">

/**
 * Where a resource's revisions come from, newest first: `restHistory(…)`, or any object with `list`. App SDK never
 * records them; the backend does.
 */
export type HistorySource<T = unknown, Id = unknown> = {
  list(id: Id, query: HistoryQuery, context: CallContext): Promise<Page<Revision<T>>>
  /** Paths never compared, besides `id`, `version` and the audit stamps. */
  ignore?: readonly string[] | undefined
  /** How the source pages: by page number (default) or by cursor. */
  cursor?: boolean | undefined
  /** Set by `restHistory`: how it calls the backend, for `app-sdk openapi`. */
  readonly wire?: RestFeedWire | undefined
}

/**
 * A field a revision changed, ready to show. `rows` holds the ids of the rows along the path, for a change inside an
 * array of rows (`lines.quantity` in the line with id 7 is `{ path: "lines.quantity", rows: ["7"] }`). A `hidden`
 * change (a password) carries no values.
 */
export type HistoryChange = {
  path: string
  rows?: readonly string[] | undefined
  before?: unknown
  after?: unknown
  hidden: boolean
}

/** A revision with its changes worked out: from the backend's `changes`, or from two consecutive snapshots. */
export type HistoryEntry<T = unknown> = {
  /** Stable while more pages load: the revision's id, else its time and place in the list. */
  id: string
  /** The backend's revision id, as it sent it. */
  revision?: string | number | undefined
  at: Date
  actor?: RevisionActor | undefined
  kind: RevisionKind
  action?: string | undefined
  step?: string | undefined
  message?: string | undefined
  reason?: string | undefined
  changes: readonly HistoryChange[]
  snapshot?: T | undefined
}

export type DiffOptions = {
  /** Dotted paths never compared: a top-level key or a nested one. */
  ignore?: ReadonlySet<string> | readonly string[]
  /** Paths whose values never show (passwords): changed, with no values. */
  hidden?: ReadonlySet<string> | readonly string[]
}

const setOf = (given: ReadonlySet<string> | readonly string[] | undefined): ReadonlySet<string> =>
  given === undefined ? new Set() : given instanceof Set ? given : new Set(given)

const rowIdOf = (value: unknown): string | undefined => {
  if (!isRecord(value)) return undefined
  const id = value.id
  return isString(id) || isNumber(id) ? String(id) : undefined
}

const isRowList = (value: unknown): value is readonly Record<string, unknown>[] =>
  Array.isArray(value) && value.length > 0 && value.every((entry) => rowIdOf(entry) !== undefined)

/** A row added to or removed from a list of rows, as one change on the list's path, rather than a field inside it. */
export function isWholeRow(change: HistoryChange): boolean {
  const id = change.rows?.at(-1)
  if (id === undefined || (change.before === undefined) === (change.after === undefined)) return false
  return rowIdOf(change.before ?? change.after) === id
}

function same(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (left instanceof Date || right instanceof Date) return timeOf(left) === timeOf(right)
  if ((left === undefined || left === null) && (right === undefined || right === null)) return true
  if (Array.isArray(left) && Array.isArray(right))
    return left.length === right.length && left.every((entry, index) => same(entry, right[index]))
  if (isRecord(left) && isRecord(right)) {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)])
    return [...keys].every((key) => same(left[key], right[key]))
  }
  return false
}

// Security: a line added or removed whole goes without the parts of it that are left out or hidden.
function shownPart(value: unknown, path: string, unseen: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) return value.map((entry) => shownPart(entry, path, unseen))
  if (!isRecord(value) || value instanceof Date) return value
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, held]) => {
      const at = `${path}.${key}`
      return unseen.has(at) ? [] : [[key, shownPart(held, at, unseen)]]
    }),
  )
}

/**
 * The fields that differ between two copies of a record, nested paths first-class: records compare key by key, arrays
 * of rows with an `id` compare row by row (an added or removed row is one change on the array's path), any other array
 * as a whole. `before` undefined is a record just created; `after` undefined one removed.
 */
export function diffSnapshots(before: unknown, after: unknown, options: DiffOptions = {}): HistoryChange[] {
  const ignore = setOf(options.ignore)
  const hidden = setOf(options.hidden)
  const unseen = new Set([...ignore, ...hidden])
  const found: HistoryChange[] = []
  const push = (path: string, rows: readonly string[], was: unknown, now: unknown) => {
    const secret = hidden.has(path)
    found.push({
      path,
      ...(rows.length > 0 ? { rows } : {}),
      ...(secret || was === undefined ? {} : { before: shownPart(was, path, unseen) }),
      ...(secret || now === undefined ? {} : { after: shownPart(now, path, unseen) }),
      hidden: secret,
    })
  }
  const walk = (was: unknown, now: unknown, path: string, rows: readonly string[]) => {
    if (path !== "" && ignore.has(path)) return
    if (same(was, now)) return
    if ((isRecord(was) || was === undefined || was === null) && (isRecord(now) || now === undefined || now === null)) {
      if (!isRecord(was) && !isRecord(now)) return
      if (path !== "" && hidden.has(path)) {
        push(path, rows, was, now)
        return
      }
      const left = isRecord(was) ? was : {}
      const right = isRecord(now) ? now : {}
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)]))
        walk(left[key], right[key], path === "" ? key : `${path}.${key}`, rows)
      return
    }
    if ((isRowList(was) || was === undefined) && (isRowList(now) || now === undefined) && !hidden.has(path)) {
      const left = new Map((was ?? []).map((row) => [rowIdOf(row)!, row]))
      const right = new Map((now ?? []).map((row) => [rowIdOf(row)!, row]))
      for (const [id, row] of left) {
        const next = right.get(id)
        if (next === undefined) push(path, [...rows, id], row, undefined)
        else
          for (const key of new Set([...Object.keys(row), ...Object.keys(next)]))
            walk(row[key], next[key], `${path}.${key}`, [...rows, id])
      }
      for (const [id, row] of right) if (!left.has(id)) push(path, [...rows, id], undefined, row)
      return
    }
    push(path, rows, was, now)
  }
  walk(before, after, "", [])
  return found
}

/**
 * What `historyEntries` reads of a resource: its audit stamps, the source's `ignore`, and the fields and columns that
 * hide values.
 */
export type HistoryResource = Pick<AnyResource, "audit" | "formFields" | "properties"> & {
  readonly key?: string
  readonly fields?: Fields
  recordColumns?(): readonly ColumnNode[]
}

type ColumnNode = {
  readonly key: string
  readonly can?: ((context: CanContext) => boolean) | undefined
  readonly relation?: { readonly key: string } | undefined
  readonly columns?: readonly ColumnNode[] | undefined
}

type FieldNode = {
  readonly key: string
  readonly kind: FieldKind
  readonly transient?: boolean | undefined
  readonly can?: ((context: CanContext) => boolean) | undefined
  readonly fields?: readonly FieldNode[] | undefined
}

function hiddenPaths(fields: readonly FieldNode[], prefix: string, found: Set<string>, refused: Refused) {
  for (const field of fields) {
    const path = prefix === "" ? field.key : `${prefix}.${field.key}`
    if (field.kind === FieldKind.password || field.transient === true || refused(field.can)) found.add(path)
    if (field.fields) hiddenPaths(field.fields, path, found, refused)
  }
}

type Refused = (can: ((context: CanContext) => boolean) | undefined) => boolean

function secretProperties(properties: readonly SchemaProperty[], prefix: string, found: Set<string>) {
  for (const property of properties) {
    const path = prefix === "" ? property.key : `${prefix}.${property.key}`
    if (property.format === JsonFormat.password) found.add(path)
    if (property.properties) secretProperties(property.properties, path, found)
    if (property.items?.properties) secretProperties(property.items.properties, path, found)
  }
}

/** Whose permissions hide values: a field or column whose `can` refuses the session shows as changed, with none. */
export type HistoryPathsOptions = { session?: Session | undefined }

/**
 * The paths `historyEntries` leaves out (`id`, `version`, the audit stamps, `data`, the source's `ignore`) and those it hides:
 * passwords, transient fields, and the fields and columns `session` may not see.
 */
export function historyPaths(
  resource: HistoryResource,
  options: HistoryPathsOptions = {},
): { ignore: Set<string>; hidden: Set<string> } {
  const audit = resource.audit
  const ignore = new Set<string>([
    "id",
    "version",
    ...(audit?.history?.ignore ?? []),
    ...dataPathsOf(resource.fields ?? {}),
  ])
  for (const key of [audit?.createdAt, audit?.createdBy, audit?.updatedAt, audit?.updatedBy])
    if (key !== undefined) ignore.add(key)
  return { ignore, hidden: pathsHidden(resource, (can) => !showsTo(can, options.session)) }
}

function columnPaths(columns: readonly ColumnNode[], prefix: string, found: Set<string>, refused: Refused) {
  for (const { key, can, relation, columns: children } of columns) {
    if (refused(can)) for (const name of [key, relation?.key]) if (name !== undefined) found.add(`${prefix}${name}`)
    if (children) columnPaths(children, `${prefix}${key}.`, found, refused)
  }
}

function pathsHidden(resource: HistoryResource, refused: Refused): Set<string> {
  const hidden = new Set<string>()
  hiddenPaths(resource.formFields(FormStage.create), "", hidden, refused)
  hiddenPaths(resource.formFields(FormStage.edit), "", hidden, refused)
  columnPaths(resource.recordColumns?.() ?? [], "", hidden, refused)
  secretProperties(resource.properties(), "", hidden)
  return hidden
}

/** The paths no one reads back, whoever they are: passwords and transient fields. */
export const secretPaths = (resource: HistoryResource): Set<string> => pathsHidden(resource, () => false)

function dateOf(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value)
}

function kindOf(revision: Revision, previous: Revision | undefined, oldest: boolean): RevisionKind {
  if (revision.kind !== undefined) return revision.kind
  if (revision.snapshot === null) return RevisionKind.removed
  if (previous === undefined && oldest) return RevisionKind.created
  return RevisionKind.updated
}

const isWritten = (value: unknown): value is string => isString(value) && value.trim() !== ""

/** It says what was done (`action` or `message`), rather than only which fields changed. */
export function isActionEntry(entry: { action?: string | undefined; message?: string | undefined }): boolean {
  return isWritten(entry.action) || isWritten(entry.message)
}

const isActionOnly = (revision: Revision) =>
  isActionEntry(revision) && revision.snapshot === undefined && (revision.changes ?? []).length === 0

const under = (path: string, paths: ReadonlySet<string>) =>
  [...paths].some((given) => path === given || path.startsWith(`${given}.`))

function givenChanges(changes: readonly RevisionChange[], ignore: ReadonlySet<string>, hidden: ReadonlySet<string>) {
  const unseen = new Set([...ignore, ...hidden])
  return changes
    .filter((change) => !under(change.path, ignore))
    .map((change): HistoryChange => {
      const secret = under(change.path, hidden)
      return {
        path: change.path,
        ...(secret || change.before === undefined ? {} : { before: shownPart(change.before, change.path, unseen) }),
        ...(secret || change.after === undefined ? {} : { after: shownPart(change.after, change.path, unseen) }),
        hidden: secret,
      }
    })
}

function writtenIn({ action, step, message, reason }: Revision) {
  const written = Object.entries({ action, step, message, reason }).filter((pair): pair is [string, string] =>
    isWritten(pair[1]),
  )
  return Object.fromEntries(written)
}

export type HistoryEntriesOptions = HistoryPathsOptions & {
  /** No older revision exists past the last one: its snapshot diffs against nothing, as a record just created. */
  complete: boolean
}

/**
 * Revisions newest first, as entries with their changes. A snapshot diffs against the next (older) revision's, past
 * any that only says what was done; the oldest one, while more pages remain, has nothing to diff against and is left
 * out until they load.
 */
export function historyEntries<T>(
  resource: HistoryResource,
  revisions: readonly Revision<T>[],
  options: HistoryEntriesOptions,
): HistoryEntry<T>[] {
  const { ignore, hidden } = historyPaths(resource, options)
  const entries: HistoryEntry<T>[] = []
  revisions.forEach((revision, index) => {
    const actionOnly = isActionOnly(revision)
    const older = revisions.find((candidate, at) => at > index && !isActionOnly(candidate))
    const oldest = older === undefined && !actionOnly
    const pending = oldest && !options.complete && revision.changes === undefined && revision.snapshot !== undefined
    if (pending) return
    const olderSnapshot = older?.snapshot ?? undefined
    const changes =
      revision.changes !== undefined
        ? givenChanges(revision.changes, ignore, hidden)
        : revision.snapshot === undefined || (older !== undefined && older.snapshot === undefined)
          ? []
          : diffSnapshots(olderSnapshot, revision.snapshot ?? undefined, { ignore, hidden })
    const at = dateOf(revision.at)
    entries.push({
      id: revision.id === undefined ? `${String(at.getTime())}#${String(index)}` : String(revision.id),
      ...(revision.id === undefined ? {} : { revision: revision.id }),
      at,
      ...(revision.actor === undefined ? {} : { actor: revision.actor }),
      kind: kindOf(revision, older, oldest && options.complete),
      ...writtenIn(revision),
      changes,
      ...(revision.snapshot === undefined || revision.snapshot === null ? {} : { snapshot: revision.snapshot }),
    })
  })
  return entries
}

/** What `readHistory` checks with and runs with. `row` is the record the permission is asked about, when it's loaded. */
export type ReadHistoryOptions<T> = RunOptions & { row?: T | undefined; notAllowed?: string | undefined }

/**
 * One page of a record's revisions, newest first, after `check(ResourceAction.history, row)`. A refusal, or a resource
 * with no `audit.history`, rejects with an `ActionRefusedError` and reads nothing.
 */
export async function readHistory<T, Id, F>(
  resource: Resource<T, Id, F>,
  id: Id,
  query: HistoryQuery,
  options: ReadHistoryOptions<T> = {},
): Promise<Page<Revision<T>>> {
  const allowed = resource.check(ResourceAction.history, options.row, {
    session: options.session,
    ...(options.notAllowed === undefined ? {} : { notAllowed: options.notAllowed }),
  })
  if (!isAllowed(allowed)) throw refusedError(ResourceAction.history, allowed.reason)
  const source = resource.audit?.history
  if (!source) throw refusedError(ResourceAction.history, ownText(english, "refusals.noHistory"))
  return callWith(options, Operation.query, (context) => source.list(id, query, context))
}

const revisionKinds = valuesOf(RevisionKind)

function actorOf(raw: unknown): RevisionActor | undefined {
  if (isString(raw) || isNumber(raw)) return { id: String(raw) }
  if (!isRecord(raw)) return undefined
  const id = raw.id ?? raw.username ?? raw.email
  if (!isString(id) && !isNumber(id)) return undefined
  const name = raw.name ?? raw.displayName
  return { id: String(id), ...(isString(name) ? { name } : {}) }
}

function changesOf(raw: unknown): RevisionChange[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.flatMap((entry: unknown) =>
    isRecord(entry) && isString(entry.path)
      ? [
          {
            path: entry.path,
            ...(entry.before === undefined ? {} : { before: entry.before }),
            ...(entry.after === undefined ? {} : { after: entry.after }),
          },
        ]
      : [],
  )
}

/**
 * Reads the default JSON shape of one revision: `{ id, at, actor: { id, name } | "id", kind, action, step, message,
 * reason | comment, snapshot | changes: [{ path, before, after }] }`. An `action` that names a kind (`"created"`) is
 * read as the `kind`. A revision without a readable `at` is dropped.
 */
export function revisionOf<T = unknown>(raw: unknown): Revision<T> | undefined {
  if (!isRecord(raw)) return undefined
  const at = raw.at
  if (!(at instanceof Date) && !isString(at) && !isNumber(at)) return undefined
  if (Number.isNaN(dateOf(at).getTime())) return undefined
  const id = raw.id
  const actor = actorOf(raw.actor)
  const changes = changesOf(raw.changes)
  const kind = [raw.kind, raw.action].find((named): named is RevisionKind => isOneOf(revisionKinds, named))
  const reason = isText(raw.reason) ? raw.reason : raw.comment
  return {
    at,
    ...(isString(id) || isNumber(id) ? { id } : {}),
    ...(actor === undefined ? {} : { actor }),
    ...(kind === undefined ? {} : { kind }),
    ...(isText(raw.action) && !isOneOf(revisionKinds, raw.action) ? { action: raw.action } : {}),
    ...(isText(raw.step) ? { step: raw.step } : {}),
    ...(isText(raw.message) ? { message: raw.message } : {}),
    ...(isText(reason) ? { reason } : {}),
    // Workaround: the backend promises its snapshot is a record of `T`; nothing here can check it.
    ...(isRecord(raw.snapshot) || raw.snapshot === null ? { snapshot: assumeType<T | null>(raw.snapshot) } : {}),
    ...(changes === undefined ? {} : { changes }),
  }
}
