import type { AnyAction } from "../action/action.ts"
import { isRequestPerTarget, namesRecord, type AnyActionRequest } from "../action/action-request.ts"
import { ActionScope, Idempotency } from "../core/constants.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import type { AnyResource } from "../resource/resource.ts"
import { HttpMethod } from "../services/http-method.ts"
import { placeholdersOf, requestTemplate } from "../services/path-template.ts"
import { answer, listOf, operationName } from "./builder.ts"
import { SchemaIo } from "../resource/schema.ts"
import { actionInputSchema, rowSchema, schemaOrProperties, type JsonSchema } from "./json-schema.ts"
import {
  bodyOf,
  idempotencyParam,
  idSchema,
  otherAnswers,
  resourceScope,
  withField,
  type DocumentContext,
} from "./resource-paths.ts"
import { object } from "./store-schemas.ts"

type Sent = { action: AnyAction; request: AnyActionRequest; resource: AnyResource }

const methods = { POST: "post", PUT: "put", PATCH: "patch", DELETE: "delete" } as const
type Method = (typeof methods)[keyof typeof methods]

/** Whether the server runs it itself, at `POST /api/actions/<id>`; one with a `request` is at its own endpoint. */
export const servedByActions = (action: AnyAction) => action.request === undefined

function without(schema: JsonSchema, names: readonly string[]): JsonSchema {
  const { $schema: _schema, required, ...rest } = schema
  if (!isRecord(rest.properties)) return schema
  const kept = Array.isArray(required) ? required.filter((name) => !names.includes(String(name))) : []
  return {
    ...rest,
    properties: Object.fromEntries(Object.entries(rest.properties).filter(([name]) => !names.includes(name))),
    ...(kept.length === 0 ? {} : { required: kept }),
  }
}

const isEmpty = (schema: JsonSchema) =>
  isRecord(schema.properties) && Object.keys(schema.properties).length === 0 && schema.additionalProperties !== true

function sentSchema({ action, request, resource }: Sent): JsonSchema | undefined {
  if (isFunction(request.body)) return { description: `Written by ${action.id}'s own \`body\`.` }
  const input = actionInputSchema(action)
  const rest = input === undefined ? undefined : without(input, placeholdersOf(request.path))
  const constants = Object.entries(request.body ?? {}).map(([name, value]): [string, JsonSchema] => [
    name,
    { const: value },
  ])
  const byIds = !namesRecord(request) && action.scopes.some((scope) => scope !== ActionScope.global)
  const ids: Record<string, JsonSchema> = byIds ? { ids: listOf(idSchema(resource)) } : {}
  const own: Record<string, JsonSchema> = { ...ids, ...Object.fromEntries(constants) }
  const required = [
    ...(action.scopes.includes(ActionScope.global) ? [] : Object.keys(ids)),
    ...constants.map(([name]) => name),
  ]
  if (rest === undefined) return required.length === 0 && !byIds ? undefined : object(own, required)
  if (Object.keys(own).length === 0) return isEmpty(rest) ? undefined : rest
  if (!isRecord(rest.properties)) return { allOf: [object(own, required), rest] }
  const asked = Array.isArray(rest.required) ? rest.required.map(String) : []
  return {
    ...rest,
    properties: { ...own, ...rest.properties },
    required: [...new Set([...required, ...asked])],
  }
}

function addRequests(context: DocumentContext, template: string, method: Method, sent: readonly Sent[]) {
  const [first] = sent
  if (first === undefined) return
  const { builder } = context
  const { request, resource } = first
  const { key, tags, tenant, versions, rowAnswer, wire } = resourceScope(context, resource)
  const words = request.path.split("/").filter((part) => part !== "" && !part.includes("{"))
  const alone = sent.length === 1
  const name = alone
    ? builder.claim(operationName(first.action.id), `action ${first.action.id}`)
    : builder.claim(operationName([key, method, ...words].join("_")), `request ${method} ${template}`)
  const label = [...new Set(sent.map(({ action }) => action.label))].join(", ")
  const ofRecord = namesRecord(request)
  const bodies = sent.flatMap((each) => {
    const schema = sentSchema(each)
    if (schema === undefined) return []
    return [builder.component(`${operationName(each.action.id)}.body`, schema)]
  })
  const sentBody = bodies.length > 1 ? { anyOf: bodies } : bodies[0]
  const body = ofRecord && versions.field !== undefined ? withField(sentBody ?? {}, versions.field) : sentBody
  const params: Record<string, JsonSchema> = {}
  for (const { properties } of [rowSchema(resource), actionInputSchema(first.action) ?? {}])
    for (const placeholder of placeholdersOf(request.path))
      if (isRecord(properties) && isRecord(properties[placeholder])) params[placeholder] = properties[placeholder]
  const uses = [
    ...new Set(
      sent.flatMap(({ action: { id, options } }) => (options.requires === false ? [] : (options.requires ?? id))),
    ),
  ]
  const returned = request.returns
    ? answer(
        label,
        builder.component(
          `${name}.result`,
          schemaOrProperties(request.returns, SchemaIo.output, () => []),
        ),
      )
    : answer(`${label}. An array of the changed records updates the app's copies without another read.`)
  builder.add(
    template,
    method,
    {
      operationId: name,
      summary: label,
      ...(alone && first.action.description !== undefined ? { description: first.action.description } : {}),
      tags,
      ...(uses.length === 0
        ? {}
        : { "x-permission": { use: uses.length === 1 ? uses[0]! : uses, resource: resource.key } }),
      parameters: [
        ...tenant,
        ...(ofRecord ? versions.headers : []),
        ...(sent.some(({ action }) => action.options.idempotency === Idempotency.key) ? [idempotencyParam] : []),
      ],
      ...(body === undefined ? {} : { requestBody: bodyOf(body, wire) }),
      responses: {
        "200": ofRecord && request.returns === undefined ? rowAnswer : returned,
        ...(ofRecord ? versions.answers : {}),
        ...otherAnswers(context, true),
      },
    },
    { ...params, id: idSchema(resource) },
  )
}

/** The endpoints the actions call by their `request`; a workflow's transitions at one endpoint share its operation. */
export function requestPaths(context: DocumentContext, actions: readonly AnyAction[]) {
  const places = new Map<string, { template: string; method: Method; sent: Sent[] }>()
  for (const action of actions) {
    const { request } = action
    const { resource } = action.options
    if (request === undefined || isRequestPerTarget(request) || resource === undefined) continue
    const template = requestTemplate(resourceScope(context, resource).base, request.path)
    const method = methods[request.method ?? HttpMethod.post]
    const place = places.get(`${method} ${template}`) ?? { template, method, sent: [] }
    place.sent.push({ action, request, resource })
    places.set(`${method} ${template}`, place)
  }
  for (const { template, method, sent } of places.values()) addRequests(context, template, method, sent)
}
