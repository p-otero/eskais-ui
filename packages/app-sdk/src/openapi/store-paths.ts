import type { AnyAction } from "../action/action.ts"
import { ApprovalStatus } from "../approval/approval-refusal.ts"
import { AuditOutcome } from "../audit/audit.ts"
import { Idempotency, JsonType, ResourceAction } from "../core/constants.ts"
import { valuesOf } from "../core/guards.ts"
import type { RestFeedWire } from "../services/rest-wire.ts"
import { ActorKind } from "../session/actor.ts"
import { answer, json, listOf, operationName, queryParam, ref, text } from "./builder.ts"
import { actionInputSchema, type JsonSchema } from "./json-schema.ts"
import { notificationPaths } from "./notification-paths.ts"
import { placeOf, templateOf } from "./place.ts"
import { idempotencyParam, otherAnswers, tenantParams, type DocumentContext } from "./resource-paths.ts"
import { flag, integer, object, pageOf } from "./store-schemas.ts"
import { type OpenApiEndpoint, type OpenApiParameter, type OpenApiThread } from "./types.ts"

const body = (schema: JsonSchema, required = true): JsonSchema => ({ required, content: json(schema) })
const oneOf = (values: readonly string[]): JsonSchema => ({ type: JsonType.string, enum: values })

function permissionOf(action: AnyAction) {
  const { requires, resource } = action.options
  if (requires === false) return {}
  return {
    "x-permission": { use: requires ?? action.id, ...(resource === undefined ? {} : { resource: resource.key }) },
  }
}

export function actionPaths(context: DocumentContext, base: string, actions: readonly AnyAction[]) {
  const { builder, source } = context
  for (const action of actions) {
    const name = builder.claim(operationName(action.id), `action ${action.id}`)
    const schema = actionInputSchema(action)
    const input = schema === undefined ? undefined : builder.component(`${name}.input`, schema)
    const id: JsonSchema = { type: [JsonType.string, JsonType.number] }
    const one = object({ id }, ["id"])
    const target: Record<string, JsonSchema> = action.options.resource
      ? { target: { oneOf: [one, object({ ids: listOf(id) }, ["ids"])] } }
      : {}
    const preview = {
      ...flag,
      description: "Answers what it would change, as `preview`, and changes nothing.",
    }
    const sent = { ...target, ...(input === undefined ? {} : { input }), preview }
    const previewed = object({ preview: ref("Preview") }, ["preview"])
    builder.add(`${base}/${encodeURIComponent(action.id)}`, "post", {
      operationId: name,
      summary: action.label,
      ...(action.description === undefined ? {} : { description: action.description }),
      tags: [action.options.resource?.key ?? "actions"],
      ...permissionOf(action),
      parameters: [
        ...tenantParams(source.tenant?.send),
        ...(action.options.idempotency === Idempotency.key ? [idempotencyParam] : []),
      ],
      requestBody: body(object(sent, input === undefined ? [] : ["input"])),
      responses: {
        "200": answer(action.label, { anyOf: [object({ result: {} }), previewed] }),
        ...otherAnswers(context, true),
      },
    })
  }
}

function approvalPaths(context: DocumentContext, base: string) {
  const tags = ["approvals"]
  const tenant = tenantParams(context.source.tenant?.send)
  context.builder.add(base, "get", {
    operationId: "approvals_list",
    summary: "The calls waiting for a person",
    tags,
    parameters: [...tenant, queryParam("status", listOf(oneOf(valuesOf(ApprovalStatus))))],
    responses: { "200": answer("Newest first.", pageOf(ref("Approval"))), ...otherAnswers(context) },
  })
  context.builder.add(`${base}/{id}`, "post", {
    operationId: "approvals_decide",
    summary: "Approves or rejects a call",
    description:
      "Only a person decides, never an agent, nor whoever asked unless the rule lets them. Approving checks the requester's permission, the records' versions and `key` again, then runs the call once.",
    tags,
    parameters: tenant,
    requestBody: body(ref("ApprovalDecision")),
    responses: {
      "200": answer("The approval as decided, with the `outcome` of its run.", ref("Approval")),
      ...otherAnswers(context),
    },
  })
}

function auditPaths(context: DocumentContext, base: string) {
  const tags = ["audit"]
  const tenant = tenantParams(context.source.tenant?.send)
  context.builder.add(base, "post", {
    operationId: "audit_append",
    summary: "Appends an entry",
    tags,
    parameters: tenant,
    requestBody: body(ref("AuditEntry")),
    responses: { "204": answer("Recorded."), ...otherAnswers(context) },
  })
  context.builder.add(base, "get", {
    operationId: "audit_list",
    summary: "The audit log",
    tags,
    parameters: [
      ...tenant,
      queryParam("outcome", oneOf(valuesOf(AuditOutcome))),
      queryParam("actor", oneOf(valuesOf(ActorKind)), "Only people's calls, or only agents'."),
      queryParam("actorId", text),
      queryParam("resource", text),
      queryParam("q", text),
      queryParam("page", { ...integer, minimum: 1 }),
      queryParam("size", { ...integer, minimum: 1 }),
    ],
    responses: { "200": answer("Newest first.", pageOf(ref("AuditEntry"))), ...otherAnswers(context) },
  })
}

function viewPaths(context: DocumentContext, base: string) {
  const tags = ["views"]
  const tenant = tenantParams(context.source.tenant?.send)
  context.builder.add(base, "get", {
    operationId: "views_list",
    summary: "The saved views of a list",
    description: "The person's own and those shared with their role, team or tenant.",
    tags,
    parameters: [...tenant, { ...queryParam("resource", text, "The list's resource key."), required: true }],
    responses: { "200": answer("The views.", listOf(ref("SavedView"))), ...otherAnswers(context) },
  })
  context.builder.add(`${base}/{id}`, "put", {
    operationId: "views_save",
    summary: "Saves a view",
    description: "The backend sets `owner`, and answers a 403 to whoever may not change or share it.",
    tags,
    parameters: tenant,
    requestBody: body(ref("SavedView")),
    responses: { "200": answer("The view as saved.", ref("SavedView")), ...otherAnswers(context) },
  })
  context.builder.add(`${base}/{id}`, "delete", {
    operationId: "views_delete",
    summary: "Deletes a view",
    tags,
    parameters: tenant,
    responses: { "204": answer("Deleted."), ...otherAnswers(context) },
  })
}

function tenantPaths(context: DocumentContext, base: string) {
  context.builder.add(base, "get", {
    operationId: "tenants_list",
    summary: "The tenants the signed-in person belongs to",
    tags: ["tenants"],
    responses: {
      "200": answer("With the person's role in each.", listOf(ref("Tenant"))),
      ...otherAnswers(context),
    },
  })
}

function sessionPaths(context: DocumentContext, base: string) {
  const tags = ["session"]
  const other = otherAnswers(context)
  const signedIn = object({ user: { type: [JsonType.object, JsonType.null] } }, ["user"], "The user the app reads.")
  context.builder.add(base, "get", {
    operationId: "session_read",
    summary: "Who is signed in",
    tags,
    responses: { "200": answer("The user; `null`, or a 401, for nobody.", signedIn), ...other },
  })
  context.builder.add(base, "post", {
    operationId: "session_sign_in",
    summary: "Signs in",
    description: "A 401 or 403 is a refused sign-in, with why in `code`.",
    tags,
    requestBody: body(object({ email: text, password: text })),
    responses: { "200": answer("The user, and the session's cookie.", signedIn), ...other },
  })
  context.builder.add(base, "delete", {
    operationId: "session_sign_out",
    summary: "Signs out",
    tags,
    responses: { "204": answer("Signed out."), ...other },
  })
}

type StoreEndpoint = Exclude<OpenApiEndpoint, "actions">

export const storePaths: Readonly<Record<StoreEndpoint, (context: DocumentContext, base: string) => void>> = {
  approvals: approvalPaths,
  audit: auditPaths,
  views: viewPaths,
  notifications: notificationPaths,
  tenants: tenantPaths,
  session: sessionPaths,
}

function feedParams({ options }: RestFeedWire): OpenApiParameter[] {
  const names = options.params
  return [
    ...tenantParams(options.tenant?.send),
    options.cursor === true
      ? queryParam(names?.cursor ?? "cursor", text, "The last page's `nextCursor`.")
      : queryParam(names?.page ?? "page", { ...integer, minimum: options.pageBase ?? 1 }),
    queryParam(names?.size ?? "size", { ...integer, minimum: 1 }),
  ]
}

function feedPath(wire: RestFeedWire | undefined) {
  if (!wire) return undefined
  const { path } = placeOf(templateOf(wire.url, "", "{id}"))
  return path === "/" ? undefined : path
}

export function historyPaths(context: DocumentContext) {
  for (const resource of context.source.resources) {
    const wire = resource.options.audit?.history?.wire
    const path = feedPath(wire)
    if (!wire || path === undefined) continue
    context.builder.add(path, "get", {
      operationId: `${operationName(resource.key)}_history`,
      summary: `${resource.label(1)}: its revisions`,
      tags: [resource.key],
      "x-permission": { use: ResourceAction.history, resource: resource.key },
      parameters: feedParams(wire),
      responses: { "200": answer("Newest first.", pageOf(ref("Revision"))), ...otherAnswers(context) },
    })
  }
}

export function threadPaths(context: DocumentContext, threads: readonly OpenApiThread[]) {
  for (const thread of threads) {
    const wire = thread.options.source.wire
    const path = feedPath(wire)
    if (!wire || path === undefined) continue
    const name = operationName(`${thread.resource.key}_${thread.id}`)
    const tags = [thread.resource.key]
    const withRecord = object({ message: ref("Message"), record: {} }, ["message"])
    context.builder.add(path, "get", {
      operationId: name,
      summary: `${thread.resource.label(1)}: its messages`,
      tags,
      parameters: feedParams(wire),
      responses: { "200": answer("Newest first.", pageOf(ref("Message"))), ...otherAnswers(context) },
    })
    context.builder.add(path, "post", {
      operationId: `${name}_post`,
      summary: `${thread.resource.label(1)}: posts a message`,
      tags,
      parameters: tenantParams(wire.options.tenant?.send),
      requestBody: body(object({ kind: text, body: text }, ["kind", "body"])),
      responses: {
        "201": answer("The message, and the record when the post changed it.", {
          anyOf: [ref("Message"), withRecord],
        }),
        ...otherAnswers(context, true),
      },
    })
  }
}
