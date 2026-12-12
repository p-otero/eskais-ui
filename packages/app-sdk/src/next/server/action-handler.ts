import type { ActionTarget, AnyAction } from "../../action/action.ts"
import { executeAction } from "../../approval/governed.ts"
import type { Approvals } from "../../approval/approval.ts"
import type { Audit } from "../../audit/audit.ts"
import { ActionTargetKind, ErrorReason, ServiceErrorKind } from "../../core/constants.ts"
import { ServiceFailure, serviceError } from "../../core/errors.ts"
import { isRecord, isString } from "../../core/guards.ts"
import { AppActionRefusedError } from "../../core/refusal.ts"
import { definedLocales, localeOfCode, packageText } from "../../i18n/app-locale.ts"
import type { AppLocales } from "../../i18n/define-locales.ts"
import type { Locale } from "../../i18n/locale.ts"
import { valueAt } from "../../services/memory-query.ts"
import { tenantOf } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import type { AnyTenant } from "../../tenant/tenant.ts"
import { bodyOf, inTenant, problemResponse, safeError, type NextRouteContext, type RouteHandler } from "./handler.ts"
import { refusalResponse } from "./handler-governance.ts"
import { withLocale } from "./locale-scope.ts"
import { isSignedIn } from "./session-guard.ts"
import { requestTenant } from "./tenant.ts"

export type ActionHandlerOptions = {
  /** The actions it serves, by id: a resource's `actions()`, a workflow's `all()`. */
  actions: readonly AnyAction[]
  /** With `tenant`, it gets the tenant the request names. An agent's token gives `session.actAs(agent, …)`. */
  session?: (context: { tenant: string | undefined }) => Session | undefined | Promise<Session | undefined>
  /** As `resourceHandler`'s: the request's tenant must be the session's, and a row in another answers 404. */
  tenant?: AnyTenant
  tenantParam?: string
  /** The route param that names the action: `action` (`app/api/actions/[action]/route.ts`). */
  actionParam?: string
  requireSignIn?: boolean
  /** A call a rule covers waits for a person: it answers 202 with the refusal until approved. */
  approvals?: Approvals
  /** Every call, refused or not, is recorded. */
  audit?: Audit
  locales?: AppLocales
  locale?: () => string | Promise<string>
}

export type ActionHandler = { POST: RouteHandler }

const said = (key: string) => packageText(`handler.${key}`)

function fail(kind: ServiceErrorKind, message: string): never {
  throw new ServiceFailure(serviceError(kind, message))
}

function idsOf(target: unknown): readonly string[] | undefined {
  if (!isRecord(target)) return undefined
  if (isString(target.id)) return [target.id]
  if (Array.isArray(target.ids)) return target.ids.filter(isString)
  return undefined
}

/**
 * Serves actions over HTTP: `POST /api/actions/<id>` with `{ target?: { id } | { ids }, input?, preview? }`. It reads
 * the target's rows through the action's resource (in the request's tenant), checks the session like `execute`, and
 * answers `{ result }`, or `{ preview }` for `preview: true` (the action's `preview`, nothing committed). With
 * `approvals`, a covered call answers 202 with the refusal; a refused one a 403 problem carrying it as `refusal`.
 */
export function actionHandler(options: ActionHandlerOptions): ActionHandler {
  const byId = new Map(options.actions.map((action) => [action.id, action]))

  async function localeOf(request: Request): Promise<Locale | undefined> {
    const locales = options.locales ?? definedLocales()
    if (options.locale) {
      const code = await options.locale()
      return locales?.get(code) ?? localeOfCode(code)
    }
    return locales?.fromRequest({ headers: request.headers })
  }

  async function rowsOf(action: AnyAction, ids: readonly string[], request: Request, session: Session | undefined) {
    const resource = action.options.resource
    if (!resource) fail(ServiceErrorKind.validation, said("noRecord"))
    const field = options.tenant?.options.field
    const tenant = tenantOf(session)
    return Promise.all(
      ids.map(async (raw): Promise<unknown> => {
        const row: unknown = await resource.service.get(resource.parseId(raw), { signal: request.signal, session })
        // Security: a row of another tenant answers as missing, as `resourceHandler` does.
        if (field !== undefined && String(valueAt(row, field)) !== String(tenant))
          fail(ServiceErrorKind.notFound, said("noRecord"))
        return row
      }),
    )
  }

  async function answer(request: Request, context: NextRouteContext): Promise<Response> {
    try {
      const params = await context.params
      const named = params[options.actionParam ?? "action"]
      const id = isString(named) ? named : Array.isArray(named) ? named.join("/") : undefined
      const action = id === undefined ? undefined : byId.get(id)
      if (!action) fail(ServiceErrorKind.notFound, said("noPath"))
      const tenant = options.tenant
      const requested = tenant
        ? await requestTenant(tenant, { params, param: options.tenantParam ?? "tenant", request })
        : undefined
      const given = await options.session?.({ tenant: requested })
      const session = tenant ? await inTenant(tenant, given, requested ?? tenantOf(given), request) : given
      if (options.requireSignIn === true && !isSignedIn(session))
        throw new ServiceFailure(
          serviceError(ServiceErrorKind.forbidden, said("signedOut"), {
            status: 401,
            reason: ErrorReason.unauthorized,
          }),
        )
      const body = await bodyOf(request)
      const sent = isRecord(body) ? body : {}
      const ids = idsOf(sent.target)
      const rows = ids === undefined ? [] : await rowsOf(action, ids, request, session)
      const target: ActionTarget<unknown> =
        ids === undefined
          ? { kind: ActionTargetKind.none }
          : rows.length === 1 && isString(isRecord(sent.target) ? sent.target.id : undefined)
            ? { kind: ActionTargetKind.row, row: rows[0] }
            : { kind: ActionTargetKind.rows, rows }
      const input: unknown = await action.parseInput(sent.input)
      const run = { session, signal: request.signal }
      if (sent.preview === true) return Response.json({ preview: await action.preview(target, input, run) })
      const result: unknown = await executeAction(action, target, input, {
        ...run,
        approvals: options.approvals,
        audit: options.audit,
      })
      return Response.json({ result: result ?? null })
    } catch (error) {
      if (error instanceof AppActionRefusedError) return refusalResponse(error)
      return problemResponse(safeError(error))
    }
  }

  return {
    POST: async (request, context) => {
      const locale = await localeOf(request).catch(() => undefined)
      return locale ? withLocale(locale, () => answer(request, context)) : answer(request, context)
    },
  }
}
