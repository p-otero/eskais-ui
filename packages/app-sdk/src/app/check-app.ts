import { FormStage, ResourceAction } from "../core/constants.ts"
import { isFunction, isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { shortId } from "../core/short-id.ts"
import { isMessageRef, type Locale } from "../i18n/locale.ts"
import { isUnchecked, saidOf } from "../field/field-said.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { AnyAction } from "../action/action.ts"
import { isRequestPerTarget } from "../action/action-request.ts"
import { actionInputSchema, rowSchema, type JsonSchema } from "../openapi/json-schema.ts"
import { placeholdersOf } from "../services/path-template.ts"
import { TenantTransport } from "../tenant/tenant.ts"
import type { AnyNav } from "../navigation/nav.ts"
import { isShortcut } from "../navigation/shortcut-keys.ts"
import { AppProblemCode, ProblemSeverity, type AppProblem } from "./check-app-problem.ts"
import { protectedTitles } from "./check-titles.ts"
import type { AnyApp } from "./define-app.ts"
import { list, missingIn, missingMessage, unnamed, untranslatedIn, wordProblems } from "./check-words.ts"
import { languagesOf, type WordModules } from "./word-modules.ts"

export { AppProblemCode, ProblemSeverity, type AppProblem } from "./check-app-problem.ts"

const destructiveVerb =
  /^(?:delete|remove|destroy|purge|erase|wipe|revoke|terminate|drop|discard|void|cancel|ban|unpublish|deactivate)(?:[A-Z_\-.]|$)/u

const resourceActions: readonly string[] = valuesOf(ResourceAction)

type Label = { key: string; label: unknown; hasTitle: boolean }

const declaredLabels = (resource: AnyResource): ReadonlyMap<string, unknown> =>
  new Map(Object.entries(resource.fields).map(([key, field]) => [key, saidOf(field).label]))

function labelsOf(resource: AnyResource): Label[] {
  const declared = declaredLabels(resource)
  const relations = new Set(Object.keys(resource.relations))
  const titled = new Set(
    resource.properties().flatMap((property) => (property.title === undefined ? [] : [property.key])),
  )
  const keys = [
    ...resource.formFields(FormStage.create).map((field) => field.key),
    ...resource.formFields(FormStage.edit).map((field) => field.key),
    ...resource.columns().flatMap((column) => (column.hidden ? [] : [column.key])),
  ]
  return [...new Set(keys)]
    .filter((key) => key !== resource.idField && !key.includes(".") && !relations.has(key))
    .map((key) => ({ key, label: declared.get(key), hasTitle: titled.has(key) }))
}

const labelPaths = (resource: AnyResource): ReadonlySet<string> =>
  new Set(["one", "other", ...labelsOf(resource).map(({ key }) => `fields.${key}`)])

function fieldLabels(resource: AnyResource, locales: readonly Locale[], problems: AppProblem[]) {
  for (const { key, label, hasTitle } of labelsOf(resource)) {
    if (isFunction(label)) continue
    const keys = isMessageRef(label)
      ? [label.key]
      : [`resources.${resource.key}.fields.${key}`, `resources.${resource.key}.fields.${key}.label`, `fields.${key}`]
    const missing = isString(label)
      ? untranslatedIn(locales, keys, resource.key)
      : isMessageRef(label)
        ? missingMessage(locales, label)
        : missingIn(locales, keys)
    if (missing.length === 0) continue
    if (isString(label)) {
      problems.push({
        severity: ProblemSeverity.warning,
        code: AppProblemCode.untranslatedLabel,
        resource: resource.key,
        key,
        locales: missing,
        message: `${resource.key}.${key} shows "${label}" in ${list(missing)}`,
        suggestion: `translate its label to ${list(missing)}`,
      })
      continue
    }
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
      suggestion:
        everywhere && !isMessageRef(label)
          ? `give the field a label`
          : `add ${keys[0] ?? key} to the ${list(missing)} catalog${missing.length === 1 ? "" : "s"}`,
    })
  }
}

function actionLabel(action: AnyAction, locales: readonly Locale[], problems: AppProblem[]) {
  const label: unknown = action.options.label
  const resource = action.options.resource?.key
  if (isFunction(label)) return
  if (isString(label)) {
    const { key: placeKey, scope } = action["~catalog"]
    const translated = placeKey("label")
    const missing = untranslatedIn(locales, [translated], scope)
    if (missing.length === 0) return
    problems.push({
      severity: ProblemSeverity.warning,
      code: AppProblemCode.untranslatedLabel,
      action: action.id,
      locales: missing,
      message: `${action.id} shows "${label}" in ${list(missing)}`,
      suggestion: `translate its label to ${list(missing)}`,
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
      suggestion: `give it a label`,
    })
    return
  }
  const missing = isMessageRef(label) ? missingMessage(locales, label) : missingIn(locales, [key])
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

function nav(app: AnyApp, given: AnyNav, problems: AppProblem[]) {
  for (const item of given.items()) {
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

type Keyed = { owner: Pick<AppProblem, "action" | "resource" | "item">; name: string; keys: string | undefined }

// Spec: keys the compiler didn't see, from JavaScript or a cast: a misspelt modifier never fires.
function shortcuts(app: AnyApp, given: AnyNav | undefined, problems: AppProblem[]) {
  const keyed: Keyed[] = [
    ...app.actions.map((action) => ({ owner: { action: action.id }, name: action.id, keys: action.options.shortcut })),
    ...app.resources.flatMap((resource) =>
      Object.entries(resource.shortcuts).map(([page, keys]) => ({
        owner: { resource: resource.key },
        name: `${resource.key}'s ${page}`,
        keys,
      })),
    ),
    ...(given?.items() ?? []).map((item) => ({
      owner: { item: item.id },
      name: `nav item ${item.id}`,
      keys: item.shortcut,
    })),
  ]
  for (const { owner, name, keys } of keyed) {
    if (keys === undefined || isShortcut(keys)) continue
    problems.push({
      severity: ProblemSeverity.error,
      code: AppProblemCode.shortcut,
      ...owner,
      message: `${name}'s shortcut "${keys}" isn't keys a person can press`,
      suggestion:
        'up to three of mod, ctrl, meta, alt and shift, then a lower-case key ("mod+shift+r"), or two keys ("g o")',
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

export type CheckAppOptions = {
  /** The app's `defineNav(…)`: its items' resources must be the app's. */
  nav?: AnyNav | undefined
  /**
   * The modules with the words the app doesn't hold (settings, `defineValues`, `defineWords`, the languages) and the translations,
   * by file: `{ "es.ts": await import("./es") }`. `app-sdk check` finds them by itself.
   */
  modules?: WordModules | undefined
}

// Spec: an address is text, and only the id's own type says whether `7` is a number.
function uncheckedId({ key, fields, idField }: AnyResource, problems: AppProblem[]) {
  const id = idField === undefined ? undefined : fields[idField]
  if (idField === undefined || id === undefined || !isUnchecked(id)) return
  problems.push({
    severity: ProblemSeverity.warning,
    code: AppProblemCode.uncheckedId,
    resource: key,
    key: idField,
    message: `${key}.${idField} names the record and is \`data\` with no schema: its address gives it as text, whatever its type says`,
    suggestion: `write \`${idField}: number()\`, or \`text()\``,
  })
}

/**
 * What the app's definitions leave open: permissions, labels in every language, confirmations, the nav's resources
 * and the tenant's transport. Deterministic, with no I/O; `app-sdk check` adds the catalogs and the sources. An app
 * with no `permissions` is open by design, so only one that declares them is checked for gaps.
 */
export function checkApp(app: AnyApp, options: CheckAppOptions = {}): AppProblem[] {
  const problems: AppProblem[] = []
  const locales = languagesOf(app, options.modules ?? {})
  for (const action of app.actions) actionLabel(action, locales, problems)
  if (options.nav !== undefined) nav(app, options.nav, problems)
  for (const action of app.actions) destructive(action, problems)
  for (const action of app.actions) actionRequest(action, problems)
  shortcuts(app, options.nav, problems)
  for (const resource of app.resources) {
    problems.push(...unnamed(resource, locales))
    fieldLabels(resource, locales, problems)
    protectedTitles(resource, problems)
    uncheckedId(resource, problems)
  }
  problems.push(...wordProblems(app, locales, { modules: options.modules, labelled: labelPaths }))
  tenants(app, problems)
  return problems
}
