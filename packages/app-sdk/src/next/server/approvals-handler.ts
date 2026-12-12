import { ApprovalDecision, type Approvals } from "../../approval/approval.ts"
import { ApprovalStatus } from "../../approval/approval-refusal.ts"
import { ErrorReason, ServiceErrorKind } from "../../core/constants.ts"
import { ServiceFailure, serviceError } from "../../core/errors.ts"
import { isOneOf, isRecord, isString, valuesOf } from "../../core/guards.ts"
import { AppActionRefusedError } from "../../core/refusal.ts"
import { packageText } from "../../i18n/app-locale.ts"
import { tenantOf } from "../../session/scope.ts"
import type { Session } from "../../session/session.ts"
import type { AnyTenant } from "../../tenant/tenant.ts"
import { bodyOf, inTenant, problemResponse, safeError, type NextRouteContext, type RouteHandler } from "./handler.ts"
import { refusalResponse } from "./handler-governance.ts"
import { isSignedIn } from "./session-guard.ts"
import { requestTenant } from "./tenant.ts"

export type ApprovalsHandlerOptions = {
  session?: (context: { tenant: string | undefined }) => Session | undefined | Promise<Session | undefined>
  /** Lists and decides only the request's tenant's approvals, which must be the session's. */
  tenant?: AnyTenant
  tenantParam?: string
  /** The route param that holds the approval's id: `id` (`app/api/approvals/[[...id]]/route.ts`). */
  idParam?: string
}

export type ApprovalsHandler = { GET: RouteHandler; POST: RouteHandler }

const said = (key: string) => packageText(`handler.${key}`)
const statuses = valuesOf(ApprovalStatus)
const decisions = valuesOf(ApprovalDecision)

function fail(kind: ServiceErrorKind, message: string, status?: number): never {
  throw new ServiceFailure(
    serviceError(kind, message, status === undefined ? {} : { status, reason: ErrorReason.unauthorized }),
  )
}

const guard =
  (run: (request: Request, context: NextRouteContext) => Promise<Response>) =>
  async (request: Request, context: NextRouteContext) => {
    try {
      return await run(request, context)
    } catch (error) {
      if (error instanceof AppActionRefusedError) return refusalResponse(error)
      return problemResponse(safeError(error))
    }
  }

/**
 * The approval inbox's route, for `restApprovals`: `GET ?status=` lists the session's tenant's approvals (pending by
 * default), `POST /<id>` with `{ decision: ApprovalDecision, note? }` decides one, running it once when approved.
 * Only a signed-in person may; the rule's `approvers` decides who else.
 */
export function approvalsHandler(approvals: Approvals, options: ApprovalsHandlerOptions = {}): ApprovalsHandler {
  async function sessionOf(request: Request, context: NextRouteContext) {
    const params = await context.params
    const tenant = options.tenant
    const requested = tenant
      ? await requestTenant(tenant, { params, param: options.tenantParam ?? "tenant", request })
      : undefined
    const given = await options.session?.({ tenant: requested })
    const session = tenant ? await inTenant(tenant, given, requested ?? tenantOf(given), request) : given
    if (!isSignedIn(session)) fail(ServiceErrorKind.forbidden, said("signedOut"), 401)
    const raw: unknown = params[options.idParam ?? "id"]
    const first: unknown = Array.isArray(raw) ? raw[0] : raw
    const id = isString(first) ? first : undefined
    return { session, id }
  }

  return {
    GET: guard(async (request, context) => {
      const { session } = await sessionOf(request, context)
      const asked = new URL(request.url).searchParams.getAll("status").filter((one) => isOneOf(statuses, one))
      const status = asked.length > 0 ? asked : [ApprovalStatus.pending]
      const tenant = tenantOf(session)
      const list = await approvals.list(
        { status, ...(tenant === undefined ? {} : { tenant }) },
        { signal: request.signal, session },
      )
      return Response.json(list)
    }),
    POST: guard(async (request, context) => {
      const { session, id } = await sessionOf(request, context)
      if (id === undefined) fail(ServiceErrorKind.notFound, said("noPath"))
      const body = await bodyOf(request)
      const decision = isRecord(body) ? body.decision : undefined
      if (!isOneOf(decisions, decision)) fail(ServiceErrorKind.validation, said("notJson"))
      const note = isRecord(body) && isString(body.note) ? body.note : undefined
      const tenant = tenantOf(session)
      const rows = await approvals.list(tenant === undefined ? {} : { tenant }, { signal: request.signal, session })
      const found = rows.find((row) => row.id === id)
      // Security: an approval of another tenant answers as missing.
      if (!found) fail(ServiceErrorKind.notFound, said("noRecord"))
      const decided = await approvals.decide(id, decision, {
        session,
        signal: request.signal,
        ...(note === undefined ? {} : { note }),
      })
      return Response.json(decided)
    }),
  }
}
