import { AuditOutcome } from "../audit/audit.ts"
import { ErrorReason, JsonFormat, JsonType, SortDirection } from "../core/constants.ts"
import { valuesOf } from "../core/guards.ts"
import { RevisionKind } from "../history/history.ts"
import { Aggregate, TimeBucket } from "../metric/aggregate.ts"
import { ActorKind } from "../session/actor.ts"
import { ThreadAuthorRole, ThreadMessageKind } from "../thread/thread.ts"
import { ViewAudience } from "../view/view-sharing.ts"
import { listOf, ref, text } from "./builder.ts"
import { pageShapesText, rowKeys, totalPaths } from "../services/page-shapes.ts"
import type { JsonSchema } from "./json-schema.ts"

export const integer: JsonSchema = { type: JsonType.integer }
export const flag: JsonSchema = { type: JsonType.boolean }
const instant: JsonSchema = { type: JsonType.string, format: JsonFormat.dateTime }
const anything: JsonSchema = {}
const oneOf = (values: readonly string[]): JsonSchema => ({ type: JsonType.string, enum: values })

export function object(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
  description?: string,
): JsonSchema {
  return {
    type: JsonType.object,
    ...(description === undefined ? {} : { description }),
    properties,
    ...(required.length === 0 ? {} : { required }),
  }
}

/** The document's shared components, by name; each is added only when something refers to it. */
export const sharedSchemas = {
  Problem: object(
    {
      type: text,
      title: text,
      status: integer,
      detail: { type: JsonType.string, description: "For a person, in the request's language." },
      reason: {
        type: JsonType.string,
        description: `Why, when the status doesn't say it: ${valuesOf(ErrorReason).join(", ")}.`,
      },
      code: { type: JsonType.string, description: "The backend's own code, which the app words and classifies." },
      errors: listOf(
        object(
          { field: text, message: text, code: text, params: object({}) },
          ["field", "message"],
          "One field's error.",
        ),
      ),
      current: { description: "The server's record, when a conflict refuses a write." },
      retryAfter: {
        type: JsonType.number,
        description: "Seconds until it may run again; or the `Retry-After` header.",
      },
    },
    ["title", "status"],
    "RFC 9457 problem details. `reason`, `code`, `errors`, `current` and `retryAfter` are optional extensions.",
  ),
  Actor: object({ kind: oneOf(valuesOf(ActorKind)), id: text, name: text }, ["kind", "id"]),
  Change: object({ path: text, before: anything, after: anything }, ["path"], "One field, by its dotted path."),
  Pending: object(
    { reason: { type: JsonType.string, description: "Why it waits, worded for the person: shown as it is." } },
    ["reason"],
    "Accepted, and not done yet: it waits for someone or something, and changed nothing so far.",
  ),
  Me: object(
    {
      permissions: {
        ...listOf(text),
        description: "The names of what the person may do. A name the app doesn't know is ignored.",
      },
    },
    ["permissions"],
    "The signed-in person: the app's `me` reads it, and `has` answers from `permissions`.",
  ),
  Capability: object(
    { allowed: flag, reason: { type: JsonType.string, description: "Why not, worded for the person." } },
    ["allowed"],
    "Whether the person may run one action on this row, as a row's `can` holds it by the action's key.",
  ),
  AuditEntry: object(
    {
      id: text,
      at: instant,
      actors: { ...listOf(ref("Actor")), description: "Who did it, the agent first, then whom it acted for." },
      tenant: text,
      resource: text,
      operation: text,
      label: text,
      ids: listOf(text),
      input: anything,
      outcome: oneOf(valuesOf(AuditOutcome)),
      detail: text,
    },
    ["id", "at", "actors", "operation", "outcome"],
  ),
  SavedView: object(
    {
      id: text,
      label: text,
      resource: text,
      state: object(
        {
          filter: object({}),
          search: text,
          sort: listOf(object({ field: text, direction: oneOf(valuesOf(SortDirection)) }, ["field", "direction"])),
          page: integer,
          size: integer,
          columns: listOf(text),
          scope: text,
          view: text,
        },
        [],
        "The list's filters, search, sort, page size and columns.",
      ),
      shared: flag,
      audience: {
        ...listOf(object({ kind: oneOf(valuesOf(ViewAudience)), id: text, label: text }, ["kind", "id"])),
        description: "The groups that see it. `shared` without one is the whole tenant.",
      },
      owner: text,
      isDefault: flag,
    },
    ["id", "label", "resource", "state"],
  ),
  Notification: object(
    {
      id: text,
      kind: text,
      at: instant,
      seenAt: { type: [JsonType.string, JsonType.null], format: JsonFormat.dateTime },
      readAt: { type: [JsonType.string, JsonType.null], format: JsonFormat.dateTime },
      archivedAt: { type: [JsonType.string, JsonType.null], format: JsonFormat.dateTime },
      snoozedUntil: { type: [JsonType.string, JsonType.null], format: JsonFormat.dateTime },
      values: object({}),
      title: text,
      body: text,
      link: {
        oneOf: [
          object({ resource: text, id: { type: [JsonType.string, JsonType.number] }, tab: text }, ["resource", "id"]),
          object({ to: text }, ["to"]),
        ],
      },
      actor: object({ id: text, name: text }, ["id"]),
      actions: listOf(text),
    },
    ["id", "kind", "at"],
  ),
  NotificationIds: object({ ids: listOf(text) }, ["ids"]),
  NotificationUntil: object({ until: instant }, ["until"], "Every one up to the newest shown."),
  Tenant: object({ id: text, name: text, role: text, logo: text }, ["id", "name"]),
  Revision: object(
    {
      id: { type: [JsonType.string, JsonType.number] },
      at: instant,
      actor: object({ id: text, name: text }, ["id"]),
      kind: oneOf(valuesOf(RevisionKind)),
      action: text,
      step: text,
      message: text,
      reason: text,
      snapshot: { description: "The whole record after it; `null` once removed. Or `changes`." },
      changes: listOf(ref("Change")),
    },
    ["at"],
  ),
  Message: object(
    {
      id: text,
      kind: oneOf(valuesOf(ThreadMessageKind)),
      body: text,
      at: instant,
      author: object({ id: text, name: text, role: oneOf(valuesOf(ThreadAuthorRole)) }, ["id"]),
    },
    ["id", "kind", "body", "at"],
  ),
  AggregateSpec: object(
    {
      fn: oneOf(valuesOf(Aggregate)),
      field: { type: JsonType.string, description: "The numeric field; `count` without one counts rows." },
      groupBy: text,
      bucket: object(
        { field: text, unit: oneOf(valuesOf(TimeBucket)) },
        ["field", "unit"],
        "A step of a date field, in UTC.",
      ),
      range: object(
        { field: text, from: instant, to: instant },
        ["field", "from", "to"],
        "`from` included, `to` left out.",
      ),
    },
    ["fn"],
  ),
  AggregateResult: object(
    {
      value: { type: [JsonType.number, JsonType.null] },
      count: { type: JsonType.integer, description: "The rows it read." },
      groups: listOf(object({ group: text, value: { type: [JsonType.number, JsonType.null] } }, ["group", "value"])),
      series: listOf(
        object(
          {
            bucket: { type: JsonType.string, format: JsonFormat.date },
            value: { type: [JsonType.number, JsonType.null] },
          },
          ["bucket", "value"],
        ),
      ),
      truncated: { type: JsonType.boolean, description: "It read only the first rows of a larger set." },
    },
    ["value", "count"],
    "Over only the rows the person could list with the same filter and search.",
  ),
} as const satisfies Record<string, JsonSchema>

export type SharedSchema = keyof typeof sharedSchemas

// Spec: `meta` holds whatever else the backend likes, so only its total has a type.
const schemaAt = ([key, ...deeper]: readonly string[]): JsonSchema =>
  key === undefined ? integer : { properties: { [key]: schemaAt(deeper) } }

const requiredAt = ([key, ...deeper]: readonly string[]): JsonSchema =>
  key === undefined ? integer : { type: JsonType.object, properties: { [key]: requiredAt(deeper) }, required: [key] }

/** A page with its `summary`, under that name or beside the page's own members, as `read` finds it. */
export const withSummary = (page: JsonSchema, summary: JsonSchema): JsonSchema => ({
  allOf: [page, { anyOf: [object({ summary }, ["summary"]), summary] }],
})

/**
 * A page in any shape the default `read` takes, from the same list: the bare array, or its rows under one of `rowKeys`
 * or `lists`. A bare array holds no `summary`.
 */
export function pageOf(
  items: JsonSchema,
  { lists = [], summary }: { lists?: readonly string[]; summary?: JsonSchema | undefined } = {},
): JsonSchema {
  const keys = [...rowKeys, ...lists]
  const said = {
    ...Object.fromEntries(totalPaths.map(([key, ...deeper]) => [key, schemaAt(deeper)])),
    hasMore: flag,
    nextCursor: { type: [JsonType.string, JsonType.null] },
  }
  const pages = keys.map((key) => object({ [key]: listOf(items), ...said }, [key]))
  const description = pageShapesText(keys)
  if (summary === undefined) return { description, anyOf: [...pages, listOf(items)] }
  return withSummary({ description, anyOf: pages }, summary)
}

/** How many there are: the number, or an object with it in `count` or where a page has its total. */
export const countSchema: JsonSchema = {
  anyOf: [integer, object({ count: integer }, ["count"]), ...totalPaths.map((path) => requiredAt(path))],
}
