import { FormStage, ResourceAction } from "../core/constants.ts"
import { isFunction, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { isMessageRef, type Locale } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { AnyAction } from "../action/action.ts"
import { isRequestPerTarget } from "../action/action-request.ts"
import { actionInputSchema, rowSchema, type JsonSchema } from "../openapi/json-schema.ts"
import { placeholdersOf } from "../services/path-template.ts"
import { TenantTransport } from "../tenant/tenant.ts"
import type { AnyApp } from "./define-app.ts"

export const ProblemSeverity = { error: "error", warning: "warning" } as const
export type ProblemSeverity = (typeof ProblemSeverity)[keyof typeof ProblemSeverity]

export const AppProblemCode = {
  resourceWithoutPermissions: "resource-without-permissions",
  unknownRuleResource: "unknown-rule-resource",
  actionLabel: "action-label",
  actionWithoutPermission: "action-without-permission",
  literalLabel: "literal-label",
  refusalWithoutReason: "refusal-without-reason",
  navMissingResource: "nav-missing-resource",
  destructiveWithoutConfirm: "destructive-without-confirm",
  actionRequest: "action-request",
  fieldLabel: "field-label",
  rawFetch: "raw-fetch",
  tenantTransport: "tenant-transport",
  tenantField: "tenant-field",
  tenantUndeclared: "tenant-undeclared",
  appModule: "app-module",
} as const
export type AppProblemCode = (typeof AppProblemCode)[keyof typeof AppProblemCode]

export type AppProblem = {
  severity: ProblemSeverity
  code: AppProblemCode
  message: string
  resource?: string
  action?: string
  /** A nav item's id. */
  item?: string
  key?: string
  locales?: readonly string[]
  file?: string
  line?: number
  suggestion?: string
}

const destructiveVerb =
  /^(?:delete|remove|destroy|purge|erase|wipe|revoke|terminate|drop|discard|void|cancel|ban|unpublish|deactivate)(?:[A-Z_\-.]|$)/u

/** Spec: a rule that names why returns `refuse(…)`, a `{ allowed: false, reason }` or a message; its source says so. */
const namesReason = /\brefuse\s*\(|\breason\b|\bmsg\s*\(|\ballowed\s*:/u

const resourceActions: readonly string[] = valuesOf(ResourceAction)

const shortId = (id: string, resource: string | undefined) =>
  resource !== undefined && id.startsWith(`${resource}.`) ? id.slice(resource.length + 1) : id

const list = (values: readonly string[]) => values.join(", ")

function missingIn(locales: readonly Locale[], keys: readonly string[]) {
  return locales.filter((locale) => !keys.some((key) => locale.has(key))).map((locale) => locale.code)
}

function refusesWithoutReason(rule: unknown) {
  return isFunction(rule) && !namesReason.test(Function.prototype.toString.call(rule))
}

type Label = { key: string; label: unknown; hasTitle: boolean }

function declaredLabels(resource: AnyResource): Map<string, unknown> {
  const labels = new Map<string, unknown>()
  const entries: readonly unknown[] = resource.options.fields ?? []
  for (const entry of entries) {
    if (!isRecord(entry)) continue
    const group = groupFields(entry)
    for (const field of group ?? [entry]) if (isString(field.key)) labels.set(field.key, field.label)
  }
  for (const column of resource.options.columns ?? []) if (!labels.has(column.key)) labels.set(column.key, column.label)
  return labels
}

function groupFields(entry: Record<string, unknown>): readonly Record<string, unknown>[] | undefined {
  if (!isString(entry.group) || !Array.isArray(entry.fields)) return undefined
  const fields: readonly unknown[] = entry.fields
  return fields.filter(isRecord)
}

function labelsOf(resource: AnyResource): Label[] {
  const declared = declaredLabels(resource)
  const relations = new Set(Object.keys(resource.relations))
  const titled = new Set(
    resource.properties().flatMap((property) => (property.title === undefined ? [] : [property.key])),
  )
  const keys = [
    ...resource.fields(FormStage.create).map((field) => field.key),
    ...resource.fields(FormStage.edit).map((field) => field.key),
    ...resource.columns().flatMap((column) => (column.hidden ? [] : [column.key])),
  ]
  return [...new Set(keys)]
    .filter((key) => key !== "id" && !key.includes(".") && !relations.has(key))
    .map((key) => ({ key, label: declared.get(key), hasTitle: titled.has(key) }))
}

function fieldLabels(resource: AnyResource, locales: readonly Locale[], problems: AppProblem[]) {
  for (const { key, label, hasTitle } of labelsOf(resource)) {
    if (isFunction(label)) continue
    if (isString(label)) {
      if (locales.length > 1)
        problems.push({
          severity: ProblemSeverity.warning,
          code: AppProblemCode.literalLabel,
          resource: resource.key,
          key,
          message: `${resource.key}.${key} is labelled "${label}" in every language`,
          suggestion: `label it with msg("resources.${resource.key}.fields.${key}"), or drop the label and add that key`,
        })
      continue
    }
    const keys = isMessageRef(label)
      ? [label.key]
      : [`resources.${resource.key}.fields.${key}`, `resources.${resource.key}.fields.${key}.label`, `fields.${key}`]
    const missing = missingIn(locales, keys)
    if (missing.length === 0) continue
    const everywhere = missing.length === locales.length
    if (everywhere && !isMessageRef(label) && hasTitle && locales.length === 1) continue
    problems.push({
      severity: everywhere && !isMessageRef(label) ? ProblemSeverity.warning : ProblemSeverity.error,
      code: AppProblemCode.fieldLabel,
      resource: resource.key,
      key: keys[0] ?? key,
      locales: missing,
      message: everywhere
        ? `${resource.key}.${key} has no label in any language: it shows ${hasTitle ? "the schema's title" : `"${key}"`}`
        : `${resource.key}.${key} has no label in ${list(missing)}`,
      suggestion: `add ${keys[0] ?? key} to the ${list(missing)} catalog${missing.length === 1 ? "" : "s"}`,
    })
  }
}

function actionLabel(action: AnyAction, locales: readonly Locale[], problems: AppProblem[]) {
  const label: unknown = action.options.label
  const resource = action.options.resource?.key
  if (isFunction(label)) return
  if (isString(label)) {
    problems.push({
      severity: ProblemSeverity.warning,
      code: AppProblemCode.literalLabel,
      action: action.id,
      message: `${action.id} is labelled "${label}" in every language`,
      suggestion:
        resource === undefined
          ? `label it with msg("<key>") and add the key to every catalog`
          : `drop the label and add resources.${resource}.actions.${shortId(action.id, resource)} to every catalog`,
    })
    return
  }
  const key = isMessageRef(label)
    ? label.key
    : resource === undefined
      ? undefined
      : `resources.${resource}.actions.${shortId(action.id, resource)}`
  if (key === undefined) {
    problems.push({
      severity: ProblemSeverity.error,
      code: AppProblemCode.actionLabel,
      action: action.id,
      message: `${action.id} has no label: menus, buttons and agents show its id`,
      suggestion: `give it label: msg("<key>") and add the key to every catalog`,
    })
    return
  }
  const missing = missingIn(locales, [key])
  if (missing.length === 0) return
  problems.push({
    severity: ProblemSeverity.error,
    code: AppProblemCode.actionLabel,
    action: action.id,
    key,
    locales: missing,
    message:
      missing.length === locales.length
        ? `${action.id}'s label ${key} is in no catalog: it shows its id`
        : `${action.id}'s label ${key} isn't in ${list(missing)}`,
    suggestion: `add ${key} to the ${list(missing)} catalog${missing.length === 1 ? "" : "s"}`,
  })
}

function refusalReasons(app: AnyApp, problems: AppProblem[]) {
  const report = (who: { resource?: string; action?: string }, name: string) =>
    problems.push({
      severity: ProblemSeverity.warning,
      code: AppProblemCode.refusalWithoutReason,
      ...who,
      message: `the can of ${name} refuses with a bare false: the person and the agent see a generic refusal`,
      suggestion: `return refuse(reason) or { allowed: false, reason: msg("…") } with why`,
    })
  for (const resource of app.resources)
    if (refusesWithoutReason(resource.options.can)) report({ resource: resource.key }, resource.key)
  for (const action of app.actions)
    if (refusesWithoutReason(action.options.can)) report({ action: action.id }, action.id)
}

function destructive(action: AnyAction, problems: AppProblem[]) {
  const { confirm, undo, resource } = action.options
  if (confirm !== undefined && confirm !== false) return
  if (undo !== undefined || !destructiveVerb.test(shortId(action.id, resource?.key))) return
  problems.push({
    severity: confirm === false ? ProblemSeverity.warning : ProblemSeverity.error,
    code: AppProblemCode.destructiveWithoutConfirm,
    action: action.id,
    message:
      confirm === false
        ? `${action.id} turns its confirmation off and has no undo`
        : `${action.id} looks destructive and has neither a confirmation nor an undo`,
    suggestion: `give it confirm: { tone: "destructive" } (its button carries data-agent-confirm), or an undo`,
  })
}

function propertyNames(schema: JsonSchema | undefined): readonly string[] {
  return isRecord(schema?.properties) ? Object.keys(schema.properties) : []
}

function actionRequest(action: AnyAction, problems: AppProblem[]) {
  const { request } = action
  const { resource, input } = action.options
  if (request === undefined || isRequestPerTarget(request) || resource === undefined) return
  const report = (message: string, suggestion: string) =>
    problems.push({
      severity: ProblemSeverity.error,
      code: AppProblemCode.actionRequest,
      action: action.id,
      message,
      suggestion,
    })
  if (!resource.service.request)
    report(
      `${action.id} sends a request, and the service of ${resource.key} has no request to send it with`,
      "give the service a request (restService and springService have one), or the action a run",
    )
  const asked = propertyNames(actionInputSchema(action))
  const send = resource.service.wire?.options.tenant?.send
  const tenant = send?.transport === TenantTransport.path ? [send.placeholder ?? "tenant"] : []
  const known = new Set(["id", ...tenant, ...propertyNames(rowSchema(resource)), ...asked])
  const unknown = placeholdersOf(request.path).filter((name) => !known.has(name))
  const unreadable = input !== undefined && asked.length === 0
  if (unknown.length > 0 && !unreadable)
    report(
      `${action.id}'s path "${request.path}" needs ${list(unknown)}, which neither ${resource.key} nor the action's input has`,
      "name a field of the record or of the input between the braces",
    )
}

function permissions(app: AnyApp, problems: AppProblem[]) {
  const { rules, grants } = app.permissions.options
  const byRole = rules?.roles !== undefined || rules?.otherwise !== undefined || grants !== undefined
  const ruled = rules?.resources ?? {}
  for (const resource of app.resources) {
    if (byRole || resource.key in ruled || resource.options.can !== undefined) continue
    problems.push({
      severity: ProblemSeverity.error,
      code: AppProblemCode.resourceWithoutPermissions,
      resource: resource.key,
      message: `nothing decides who may use ${resource.key}: every session may list, create, update and delete it`,
      suggestion: `add rules.roles (or rules.resources.${resource.key}) to definePermissions, or a can to the resource`,
    })
  }
  for (const key of Object.keys(ruled)) {
    if (app.resource(key) !== undefined) continue
    problems.push({
      severity: ProblemSeverity.warning,
      code: AppProblemCode.unknownRuleResource,
      key,
      message: `permissions rules.resources.${key} names no resource of the app`,
      suggestion: "rename it to a resource's key, or delete it",
    })
  }
}

function actionPermissions(app: AnyApp, problems: AppProblem[]) {
  for (const action of app.actions) {
    if (action.options.requires !== undefined || app.permissions.operationOf(action.id) !== undefined) continue
    problems.push({
      severity: ProblemSeverity.warning,
      code: AppProblemCode.actionWithoutPermission,
      action: action.id,
      message: `definePermissions maps no operation to ${action.id}: its sessions refuse it to everyone`,
      suggestion: `add "${action.id}" to definePermissions' uses, or give the action requires (an operation, or false to leave it to its can)`,
    })
  }
}

function nav(app: AnyApp, problems: AppProblem[]) {
  for (const item of app.nav.items()) {
    const resource = item.resource
    if (resource !== undefined) {
      if (app.resource(resource.key) !== undefined) continue
      problems.push({
        severity: ProblemSeverity.error,
        code: AppProblemCode.navMissingResource,
        item: item.id,
        resource: resource.key,
        message: `nav item ${item.id} opens ${resource.key}, which isn't one of the app's resources`,
        suggestion: `add ${resource.key} to defineApp's resources`,
      })
      continue
    }
    if (!isString(item.can) || !isOneOf(resourceActions, item.can)) continue
    if (app.resources.some((candidate) => candidate.match(item.to) !== undefined)) continue
    problems.push({
      severity: ProblemSeverity.error,
      code: AppProblemCode.navMissingResource,
      item: item.id,
      message: `nav item ${item.id} asks for "${item.can}" at ${item.to}, and no resource of the app has that page`,
      suggestion: `give it the resource (navItem(resource)), or a can of its own`,
    })
  }
}

function tenants(app: AnyApp, problems: AppProblem[]) {
  const tenant = app.tenant
  for (const resource of app.resources) {
    const sends = resource.service.capabilities.tenant !== undefined
    if (tenant === undefined) {
      if (sends)
        problems.push({
          severity: ProblemSeverity.warning,
          code: AppProblemCode.tenantUndeclared,
          resource: resource.key,
          message: `${resource.key}'s service sends a tenant, and defineApp has no tenant`,
          suggestion: "pass the app's defineTenant(…) to defineApp as tenant",
        })
      continue
    }
    if (!app.tenantScoped(resource)) continue
    if (!sends)
      problems.push({
        severity: ProblemSeverity.error,
        code: AppProblemCode.tenantTransport,
        resource: resource.key,
        message: `${resource.key} belongs to the tenant, and its service doesn't send one: it reads whatever tenant the backend picks`,
        suggestion: `pass the tenant to its service (restService(base, { tenant })), or list it in defineApp's shared`,
      })
    const server = app.services[resource.key]
    if (server !== undefined && server.capabilities.tenant === undefined && tenant.options.field === undefined)
      problems.push({
        severity: ProblemSeverity.warning,
        code: AppProblemCode.tenantField,
        resource: resource.key,
        message: `${resource.key}'s server service gets no tenant and the tenant has no field: resourceHandler can't filter its rows`,
        suggestion:
          "give defineTenant a field (the rows' tenant column), or filter by the session's tenant in the service",
      })
  }
}

/**
 * What the app's definitions leave open: permissions, labels in every language, confirmations, the nav's resources
 * and the tenant's transport. Deterministic, with no I/O; `app-sdk check` adds the catalogs and the sources.
 */
export function checkApp(app: AnyApp): AppProblem[] {
  const problems: AppProblem[] = []
  const locales = app.i18n.available()
  permissions(app, problems)
  actionPermissions(app, problems)
  for (const action of app.actions) actionLabel(action, locales, problems)
  refusalReasons(app, problems)
  nav(app, problems)
  for (const action of app.actions) destructive(action, problems)
  for (const action of app.actions) actionRequest(action, problems)
  for (const resource of app.resources) fieldLabels(resource, locales, problems)
  tenants(app, problems)
  return problems
}
