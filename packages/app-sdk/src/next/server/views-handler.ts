import { ErrorReason, ServiceErrorKind } from "../../core/constants.ts"
import { ServiceFailure, serviceError } from "../../core/errors.ts"
import { isBoolean, isRecord, isString, isText } from "../../core/guards.ts"
import type { Allowed } from "../../core/refusal.ts"
import { definedLocales, packageText } from "../../i18n/app-locale.ts"
import type { AppLocales } from "../../i18n/define-locales.ts"
import type { MessageValues } from "../../i18n/format.ts"
import { tenantOf } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import type { AnyTenant } from "../../tenant/tenant.ts"
import type { SavedView } from "../../view/saved-views.ts"
import type { SharedViewStore } from "../../view/shared-views.ts"
import { audienceFrom, defineViewSharing, type ViewAudienceEntry, type ViewSharing } from "../../view/view-sharing.ts"
import type { ViewState } from "../../view/view.ts"
import { problemResponse, safeError, type NextRouteContext, type ResourceHandler } from "./handler.ts"
import { withLocale } from "./locale-scope.ts"
import { isSignedIn } from "./session-guard.ts"
import { requestTenant, tenantSession } from "./tenant.ts"

export type ViewsHandlerOptions = {
  /** Where every saved view lives; the handler checks the rules before it reads or writes. */
  store: SharedViewStore
  /** The same rules the browser's `defineView({ sharing })` checks. Default `defineViewSharing()`. */
  sharing?: ViewSharing | undefined
  /** With `tenant`, it gets the tenant the request names. */
  session?:
    | ((context: { tenant: string | undefined }) => Session | undefined | Promise<Session | undefined>)
    | undefined
  /** The app's `defineTenant(…)`: a tenant the session doesn't belong to answers 404, and views stay in their tenant. */
  tenant?: AnyTenant | undefined
  /** The route param that holds the tenant with a path location: `tenant` by default. */
  tenantParam?: string | undefined
  /** The route param that holds the id, for `[[...id]]`: `id` by default. */
  idParam?: string | undefined
  /** A request without a signed-in session answers 401. Default true: every view is someone's. */
  requireSignIn?: boolean | undefined
  /** The app's `defineLocales(…)`: refusals answer in the request's language. Default: the app's. */
  locales?: AppLocales | undefined
}

const said = (key: string, values?: MessageValues) => packageText(`handler.${key}`, values)

function fail(kind: ServiceErrorKind, message: string): never {
  throw new ServiceFailure(serviceError(kind, message))
}

function demand(allowed: Allowed) {
  if (allowed !== true) fail(ServiceErrorKind.forbidden, allowed.reason)
}

async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.text()
  let body: unknown
  try {
    body = raw === "" ? undefined : JSON.parse(raw)
  } catch {
    body = undefined
  }
  if (!isRecord(body)) fail(ServiceErrorKind.validation, said("notJson"))
  return body
}

function stateOf(value: unknown): Partial<ViewState<unknown>> {
  return isRecord(value) ? value : {}
}

function audienceOfBody(body: Record<string, unknown>): ViewAudienceEntry[] | undefined {
  if (body.audience === undefined) return undefined
  const audience = audienceFrom(body.audience)
  if (audience === undefined) fail(ServiceErrorKind.validation, said("notJson"))
  return audience
}

function newId() {
  return `view-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Serves saved views the way `restViews` calls them: `GET ?resource=orders` lists the person's own views and those
 * shared with their tenant, role or team; `POST` and `PUT /:id` save one, `PATCH /:id` changes its label, state or
 * audience, `DELETE /:id` removes it. The `sharing` rules decide on the server: a share or a change they refuse
 * answers 403 with the reason, and a view the session doesn't see, or one in another tenant, 404.
 */
export function viewsHandler(options: ViewsHandlerOptions): ResourceHandler {
  const sharing = options.sharing ?? defineViewSharing()
  const store = options.store

  function handle(
    run: (
      request: Request,
      id: string | undefined,
      session: Session | undefined,
      tenant: string | undefined,
    ) => Promise<Response>,
  ) {
    const answer = async (request: Request, context: NextRouteContext) => {
      try {
        const params = await context.params
        const raw = params[options.idParam ?? "id"]
        const segments = raw === undefined ? [] : isString(raw) ? [raw] : raw
        if (segments.length > 1) fail(ServiceErrorKind.notFound, said("noPath"))
        const tenant = options.tenant
        const named = tenant
          ? await requestTenant(tenant, { params, param: options.tenantParam ?? "tenant", request })
          : undefined
        const given = await options.session?.({ tenant: named })
        let session = given
        if (tenant) {
          const id = named ?? tenantOf(given)
          if (id === undefined) fail(ServiceErrorKind.forbidden, packageText("tenant.none"))
          const member = await tenantSession(tenant, given, id, request.signal)
          // Security: a tenant the session doesn't belong to answers as missing, so its existence stays unknown.
          if (member === null) fail(ServiceErrorKind.notFound, said("noRecord"))
          session = member ?? given
        }
        if (options.requireSignIn !== false && !isSignedIn(session))
          throw new ServiceFailure(
            serviceError(ServiceErrorKind.forbidden, said("signedOut"), {
              status: 401,
              reason: ErrorReason.unauthorized,
            }),
          )
        return await run(request, segments[0], session, tenantOf(session))
      } catch (error) {
        return problemResponse(safeError(error))
      }
    }
    return async (request: Request, context: NextRouteContext) => {
      const locale = (options.locales ?? definedLocales())?.fromRequest({ headers: request.headers })
      return locale ? withLocale(locale, () => answer(request, context)) : answer(request, context)
    }
  }

  async function visible(id: string, session: Session | undefined, tenant: string | undefined) {
    const found = await store.get(id, { tenant })
    // Security: a view shared with a group the session isn't in answers as missing, like one in another tenant.
    if (found === undefined || !sharing.sees(found, { session })) fail(ServiceErrorKind.notFound, said("noRecord"))
    return found
  }

  // Spec: a colleague's view reaches the session without its owner's default, which is the owner's choice alone.
  function shown(view: SavedView<unknown>, session: Session | undefined): SavedView<unknown> {
    if (sharing.isOwn(view, { session }) || view.isDefault !== true) return view
    const { isDefault: _default, ...rest } = view
    return rest
  }

  async function create(
    body: Record<string, unknown>,
    id: string,
    session: Session | undefined,
    tenant: string | undefined,
  ): Promise<Response> {
    if (!isText(body.label) || !isText(body.resource)) fail(ServiceErrorKind.validation, said("notJson"))
    const owner = sharing.owner({ session })
    const audience = audienceOfBody(body)
    const view: SavedView<unknown> = {
      id,
      label: body.label,
      resource: body.resource,
      state: stateOf(body.state),
      ...(owner === undefined ? {} : { owner }),
      ...(isBoolean(body.shared) ? { shared: body.shared } : {}),
      ...(audience === undefined || audience.length === 0 ? {} : { audience }),
      ...(isBoolean(body.isDefault) ? { isDefault: body.isDefault } : {}),
    }
    if (audience !== undefined || view.shared === true) demand(sharing.checkShare(view, audience ?? [], { session }))
    const saved = await store.put(view, { tenant })
    return Response.json(saved, { status: 201 })
  }

  async function change(
    current: SavedView<unknown>,
    body: Record<string, unknown>,
    session: Session | undefined,
    tenant: string | undefined,
  ): Promise<Response> {
    const audience = audienceOfBody(body)
    const edits =
      (isString(body.label) && body.label !== current.label) ||
      (body.state !== undefined && JSON.stringify(body.state) !== JSON.stringify(current.state)) ||
      (isBoolean(body.isDefault) && body.isDefault !== (current.isDefault === true))
    if (edits) demand(sharing.checkEdit(current, { session }))
    const sameAudience =
      JSON.stringify(audience?.map(({ kind, id }) => [kind, id])) ===
      JSON.stringify(current.audience?.map(({ kind, id }) => [kind, id]) ?? [])
    if (audience !== undefined && !sameAudience) demand(sharing.checkShare(current, audience, { session }))
    const { audience: _audience, shared: _shared, ...rest } = current
    const next: SavedView<unknown> = {
      ...rest,
      ...(isText(body.label) ? { label: body.label } : {}),
      ...(body.state === undefined ? {} : { state: stateOf(body.state) }),
      ...(isBoolean(body.isDefault) ? { isDefault: body.isDefault } : {}),
      ...(audience === undefined
        ? {
            ...(current.shared === undefined ? {} : { shared: current.shared }),
            ...(current.audience === undefined ? {} : { audience: current.audience }),
          }
        : audience.length === 0
          ? {}
          : { audience }),
    }
    if (!edits && audience !== undefined && sameAudience) return Response.json(shown(current, session))
    return Response.json(shown(await store.put(next, { tenant }), session))
  }

  const patch = handle(async (request, id, session, tenant) => {
    if (id === undefined) fail(ServiceErrorKind.notFound, said("updateNeedsId"))
    const current = await visible(id, session, tenant)
    return change(current, await bodyOf(request), session, tenant)
  })

  return {
    GET: handle(async (request, id, session, tenant) => {
      if (id !== undefined) return Response.json(shown(await visible(id, session, tenant), session))
      const resource = new URL(request.url).searchParams.get("resource")
      if (resource === null || resource === "")
        fail(ServiceErrorKind.validation, said("notAFilter", { key: "resource" }))
      const views = await store.list(resource, { tenant })
      return Response.json(views.filter((view) => sharing.sees(view, { session })).map((view) => shown(view, session)))
    }),
    POST: handle(async (request, id, session, tenant) => {
      if (id !== undefined) fail(ServiceErrorKind.notFound, said("createOnCollection"))
      const body = await bodyOf(request)
      const given = isText(body.id) ? body.id : newId()
      if ((await store.get(given, { tenant })) !== undefined) fail(ServiceErrorKind.conflict, said("idChanged"))
      return create(body, given, session, tenant)
    }),
    PUT: handle(async (request, id, session, tenant) => {
      if (id === undefined) fail(ServiceErrorKind.notFound, said("updateNeedsId"))
      const body = await bodyOf(request)
      const current = await store.get(id, { tenant })
      if (current === undefined) return create(body, id, session, tenant)
      if (!sharing.sees(current, { session })) fail(ServiceErrorKind.notFound, said("noRecord"))
      return change(current, body, session, tenant)
    }),
    PATCH: patch,
    DELETE: handle(async (_request, id, session, tenant) => {
      if (id === undefined) fail(ServiceErrorKind.validation, said("removeById"))
      const current = await visible(id, session, tenant)
      demand(sharing.checkRemove(current, { session }))
      await store.remove(id, { tenant })
      return new Response(null, { status: 204 })
    }),
  }
}
