import { Idempotency, JsonType, ResourceAction, VersionRead, VersionSend } from "../core/constants.ts"
import { isRecord, isString } from "../core/guards.ts"
import { ErrorFormat } from "../errors/formats.ts"
import { exportMediaType } from "../export/export-body.ts"
import { englishLocale, localeOr } from "../i18n/app-locale.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import type { AnyResource } from "../resource/resource.ts"
import { BodyEncoding } from "../services/body-encoding.ts"
import { HttpMethod } from "../services/rest-service.ts"
import type { RestWire } from "../services/rest-wire.ts"
import { TenantTransport, type TenantSend } from "../tenant/tenant.ts"
import {
  answer,
  headerParam,
  json,
  listOf,
  operationName,
  queryParam,
  ref,
  text,
  type DocumentBuilder,
} from "./builder.ts"
import { createSchema, rowSchema, schemaOrProperties, updateSchema, type JsonSchema } from "./json-schema.ts"
import { SchemaIo, zodIntrospect } from "../resource/schema.ts"
import { filterParams, idsParam, listParams } from "./list-params.ts"
import { recordTemplate, templateOf } from "./place.ts"
import { countSchema, integer, object, pageOf, withSummary } from "./store-schemas.ts"
import type { OpenApiParameter, OpenApiSource } from "./types.ts"

export type DocumentContext = {
  builder: DocumentBuilder
  source: OpenApiSource
}

const problem: JsonSchema = { $ref: "#/components/responses/Problem" }

/** The answers every call may have beside its own: a problem, and for a write 202 when it waits and isn't done. */
export function otherAnswers(_context: DocumentContext, writes = false): Record<string, JsonSchema> {
  return {
    ...(writes ? { "202": answer("Accepted: it waits, and changed nothing yet.", ref("Pending")) } : {}),
    default: problem,
  }
}

/** How a request says which tenant it is for; a `{tenant}` in the path says it itself. */
export function tenantParams(send: TenantSend | undefined): OpenApiParameter[] {
  if (send?.transport === TenantTransport.header)
    return [headerParam(send.name ?? "X-Tenant-Id", "The tenant the request is for.", true)]
  if (send?.transport === TenantTransport.query)
    return [{ ...queryParam(send.name ?? "tenant", text, "The tenant the request is for."), required: true }]
  return []
}

export const idempotencyParam = headerParam("Idempotency-Key", "One per submit, the same on every retry: run it once.")

function defaultBase(resource: AnyResource) {
  const scope = resource.scope
  return scope ? `/api/${scope.parent().key}/{${scope.key}}/${resource.key}` : `/api/${resource.key}`
}

function titlesOf(resource: AnyResource) {
  const current = localeOr(undefined)
  const words = current.has("listTool") ? current : englishLocale()
  const labels = dataLabelsOf(words, resource.gender, resource.key)
  const one = resource.label(1)
  return {
    list: labels.listTool(resource.label(2)),
    get: one,
    create: resource.createLabel ?? labels.create(one),
    update: labels.editRecord(one),
    remove: labels.removeRecords(one),
    restore: labels.restore,
  }
}

function listSchema(wire: RestWire | undefined, row: JsonSchema, summary: JsonSchema | undefined): JsonSchema {
  if (wire?.spring) {
    const whole = { totalElements: integer, totalPages: integer }
    const page = object(
      {
        content: listOf(row),
        number: integer,
        size: integer,
        last: { type: JsonType.boolean },
        ...(wire.spring.slice ? {} : whole),
      },
      ["content"],
      wire.spring.slice ? "Spring Data's `Slice`." : "Spring Data's `Page`.",
    )
    return summary === undefined ? page : withSummary(page, summary)
  }
  if (wire?.options.read) return { description: "The service's own `read` takes the rows out of it." }
  return pageOf(row, { summary })
}

function summarySchema(builder: DocumentBuilder, resource: AnyResource, key: string) {
  const summary = resource.options.summary
  if (!summary) return undefined
  const introspect = resource.options.introspect ?? zodIntrospect
  const schema = schemaOrProperties(summary.schema, SchemaIo.output, () => introspect(summary.schema) ?? [])
  // Spec: a summary may sit beside the page's own members, which a closed object would refuse.
  const { additionalProperties: _closed, ...open } = schema
  return builder.component(`${key}_summary`, open)
}

export function bodyOf(schema: JsonSchema, wire: RestWire | undefined): JsonSchema {
  if (wire?.options.body !== BodyEncoding.multipart) return { required: true, content: json(schema) }
  const part = wire.options.dataPart ?? "data"
  return {
    required: true,
    content: {
      "multipart/form-data": {
        schema: {
          ...object({ [part]: schema }, [part], "The record as JSON, and each file under its field's key."),
          additionalProperties: { type: JsonType.string, contentMediaType: "application/octet-stream" },
        },
        encoding: { [part]: { contentType: "application/json" } },
      },
    },
  }
}

type Versions = {
  etag: boolean
  field: string | undefined
  /** An update's; a delete has no body for the field, so it always says it in `If-Match`. */
  headers: readonly OpenApiParameter[]
  ifMatch: readonly OpenApiParameter[]
  answers: Record<string, JsonSchema>
}

function versionsOf(resource: AnyResource, wire: RestWire | undefined, row: JsonSchema): Versions {
  const version = wire?.options.version
  if (version === undefined && resource.options.concurrency === undefined)
    return { etag: false, field: undefined, headers: [], ifMatch: [], answers: {} }
  const stale = { allOf: [ref("Problem"), object({ [version?.current ?? "current"]: row })] }
  const ifMatch = headerParam("If-Match", "The version the record had when it was read.")
  const description = "The record changed since it was read; with its current version, the app can show both."
  if (version?.send === VersionSend.field)
    return {
      etag: false,
      field: version.field ?? "version",
      headers: [],
      ifMatch: [ifMatch],
      answers: { "409": answer(description, stale) },
    }
  return {
    etag: version === undefined || version.read === VersionRead.etag,
    field: undefined,
    headers: [ifMatch],
    ifMatch: [ifMatch],
    answers: { "412": answer(description, stale) },
  }
}

export function withField(schema: JsonSchema, field: string | undefined): JsonSchema {
  if (field === undefined) return schema
  return { allOf: [schema, object({ [field]: { type: [JsonType.string, JsonType.integer] } })] }
}

export function idSchema(resource: AnyResource): JsonSchema {
  const id = resource.properties().find((property) => property.key === resource.idField)
  if (id !== undefined && id.type === undefined) return { type: [JsonType.string, JsonType.integer] }
  const type = id?.type
  return { type: type === JsonType.integer || type === JsonType.number ? type : JsonType.string }
}

const mediaType = (type: string) => type.split(";")[0] ?? type
const file: JsonSchema = {
  schema: { type: JsonType.string, contentMediaType: "application/octet-stream" },
}

const rowCan: JsonSchema = {
  type: JsonType.object,
  additionalProperties: ref("Capability"),
  description: "Optional: whether the person may run each action on this row, by the action's key (`refund`).",
}

// Spec: a row of a resource with actions may say, by action, whether the person may run it: `row?.can?.refund`.
function withCan(schema: JsonSchema, resource: AnyResource, source: OpenApiSource): JsonSchema {
  const acted = source.actions?.some((action) => action.options.resource === resource) === true
  const { properties } = schema
  if (!acted || !isRecord(properties) || "can" in properties) return schema
  return { ...schema, properties: { ...properties, can: rowCan } }
}

/** How the document describes a resource: where it is, and what its calls send and answer. */
export function resourceScope(context: DocumentContext, resource: AnyResource) {
  const { builder, source } = context
  const wire = resource.service.wire
  const key = operationName(resource.key)
  const row = builder.component(key, withCan(rowSchema(resource), resource, source))
  const versions = versionsOf(resource, wire, row)
  const titles = titlesOf(resource)
  const tenantSend =
    wire || source.tenantScoped?.(resource) === false ? wire?.options.tenant?.send : source.tenant?.send
  return {
    context,
    resource,
    builder,
    wire,
    options: wire?.options,
    paths: wire?.options.paths ?? {},
    base: wire?.base ?? defaultBase(resource),
    key,
    row,
    versions,
    titles,
    tags: [resource.key],
    tenant: tenantParams(tenantSend),
    id: { id: idSchema(resource) },
    name: (operation: string) => builder.claim(`${key}_${operation}`, `resource ${resource.key}`),
    rowAnswer: {
      ...answer(titles.get, row),
      ...(versions.etag ? { headers: { ETag: { description: "Its version, for `If-Match`.", schema: text } } } : {}),
    },
    sentOnce: (action: ResourceAction) =>
      resource.options.idempotency?.[action] === Idempotency.key ? [idempotencyParam] : [],
  }
}

type Scope = ReturnType<typeof resourceScope>

function readPaths({
  context,
  resource,
  builder,
  wire,
  options,
  paths,
  base,
  key,
  row,
  titles,
  tags,
  tenant,
  id,
  name,
  rowAnswer,
}: Scope) {
  const other = otherAnswers(context)
  const whole = listSchema(wire, row, summarySchema(builder, resource, key))
  const answers = options?.aggregate === true ? { anyOf: [whole, ref("AggregateResult")] } : whole
  builder.add(templateOf(paths.list, base), "get", {
    operationId: name("list"),
    summary: titles.list,
    tags,
    parameters: [...tenant, ...listParams(resource, wire)],
    responses: {
      "200": {
        description: titles.list,
        content: {
          ...json(answers),
          [mediaType(exportMediaType.csv)]: { schema: text },
          [mediaType(exportMediaType.xlsx)]: file,
        },
      },
      ...other,
    },
  })
  if (options?.batch !== undefined && options.batch !== false)
    builder.add(paths.getMany ?? base, "get", {
      operationId: name("get_many"),
      summary: titles.list,
      tags,
      parameters: [...tenant, idsParam(wire)],
      responses: { "200": answer(titles.list, whole), ...other },
    })
  if (paths.count !== undefined) {
    builder.add(templateOf(paths.count, base), "get", {
      operationId: name("count"),
      summary: `${titles.list}: how many match`,
      tags,
      parameters: [...tenant, ...filterParams(resource, wire)],
      responses: { "200": answer("How many match.", countSchema), ...other },
    })
  }
  builder.add(
    recordTemplate(paths.get, base),
    "get",
    {
      operationId: name("get"),
      summary: titles.get,
      tags,
      parameters: tenant,
      responses: { "200": rowAnswer, ...other },
    },
    id,
  )
}

function writePaths({
  context,
  resource,
  builder,
  wire,
  options,
  paths,
  base,
  key,
  versions,
  titles,
  tags,
  tenant,
  id,
  name,
  rowAnswer,
  sentOnce,
}: Scope) {
  const other = otherAnswers(context, true)
  const replaces = options?.updateMethod === HttpMethod.put
  builder.add(templateOf(paths.create, base), "post", {
    operationId: name("create"),
    summary: titles.create,
    tags,
    parameters: [...tenant, ...sentOnce(ResourceAction.create)],
    requestBody: bodyOf(builder.component(`${key}.create`, createSchema(resource)), wire),
    responses: { "201": rowAnswer, ...other },
  })
  const changes = builder.component(`${key}.update`, updateSchema(resource, replaces))
  builder.add(
    recordTemplate(paths.update, base),
    replaces ? "put" : "patch",
    {
      operationId: name("update"),
      summary: titles.update,
      tags,
      parameters: [...tenant, ...versions.headers, ...sentOnce(ResourceAction.update)],
      requestBody: bodyOf(withField(changes, versions.field), wire),
      responses: { "200": rowAnswer, ...versions.answers, ...other },
    },
    id,
  )
  builder.add(
    recordTemplate(paths.remove, base),
    "delete",
    {
      operationId: name("delete"),
      summary: titles.remove,
      tags,
      parameters: [...tenant, ...versions.ifMatch, ...sentOnce(ResourceAction.remove)],
      responses: { "204": answer(titles.remove), ...versions.answers, ...other },
    },
    id,
  )
}

function bulkPaths({
  context,
  resource,
  builder,
  wire,
  options,
  paths,
  base,
  titles,
  tags,
  tenant,
  name,
  sentOnce,
}: Scope) {
  const other = otherAnswers(context, true)
  const byQuery = options?.bulkByQuery === true
  const matching = [
    ...tenant,
    ...filterParams(resource, wire),
    queryParam("except", listOf(text), "All that match but these ids."),
  ]
  if (byQuery)
    builder.add(isString(paths.remove) ? paths.remove : base, "delete", {
      operationId: name("delete_matching"),
      summary: titles.remove,
      tags,
      parameters: matching,
      responses: { "204": answer(titles.remove), ...other },
    })
  if (options ? options.restore === true : resource.softDelete)
    builder.add(paths.restore ?? `${base.replace(/\/$/u, "")}/restore`, "post", {
      operationId: name("restore"),
      summary: titles.restore,
      tags,
      parameters: [...(byQuery ? matching : tenant), ...sentOnce(ResourceAction.restore)],
      requestBody: {
        required: !byQuery,
        content: json(object({ ids: listOf(idSchema(resource)) }, ["ids"])),
      },
      responses: { "204": answer(titles.restore), ...other },
    })
}

export function resourcePaths(context: DocumentContext, resource: AnyResource) {
  const scope = resourceScope(context, resource)
  readPaths(scope)
  if (resource.service.capabilities.readOnly === true) return
  writePaths(scope)
  bulkPaths(scope)
}

const restError = object(
  {
    message: text,
    code: text,
    errors: listOf(object({ field: text, code: text, message: text })),
    current: {},
  },
  ["message", "code"],
)

const springError = object(
  {
    timestamp: text,
    status: integer,
    error: text,
    message: text,
    path: text,
    errors: listOf(object({ entity: text, property: text, message: text })),
  },
  [],
  "Spring Boot's error, or Spring Data REST's `errors`.",
)

/** The bodies a service reads besides a problem, when it names the backend's own format. */
export function errorBodies(resources: readonly AnyResource[]): Record<string, JsonSchema> {
  const formats = new Set(resources.map((resource) => resource.service.wire?.options.errorFormat))
  const bodies = [
    ...(formats.has(ErrorFormat.rest) ? [restError] : []),
    ...(formats.has(ErrorFormat.spring) ? [springError] : []),
  ]
  return bodies.length === 0 ? {} : { "application/json": { schema: { anyOf: bodies } } }
}
