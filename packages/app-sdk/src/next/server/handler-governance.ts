import type { Approvals, ResourceCall } from "../../approval/approval.ts"
import { isApprovalRefusal, RefusalCause } from "../../approval/approval-refusal.ts"
import { audited, auditOutcomeOf, type Audit } from "../../audit/audit.ts"
import type { ResourceAction } from "../../core/constants.ts"
import { ServiceErrorKind } from "../../core/constants.ts"
import type { AppActionRefusedError } from "../../core/refusal.ts"
import type { AnyResource } from "../../resource/resource.ts"
import type { Session } from "../../session/session.ts"

/**
 * An action or write that didn't run, as JSON: 202 for one waiting for approval (its body is the refusal, which
 * `restService` turns back into an `ApprovalRefusedError`), else a 403 problem that carries it as `refusal`.
 */
export function refusalResponse(error: AppActionRefusedError): Response {
  if (isApprovalRefusal(error) && error.because === RefusalCause.approvalPending)
    return Response.json(error.toJSON(), { status: 202 })
  return Response.json(
    {
      type: "about:blank",
      title: ServiceErrorKind.forbidden,
      status: 403,
      detail: error.message,
      refusal: error.toJSON(),
    },
    { status: 403, headers: { "content-type": "application/problem+json" } },
  )
}

/** A resource's writes through the app's approvals, recorded in its audit log, for `resourceHandler`. */
export function governedWrites(
  resource: AnyResource,
  options: { approvals?: Approvals | undefined; audit?: Audit | undefined },
) {
  const entryOf = (operation: ResourceAction, session: Session | undefined, call: ResourceCall) => {
    const title = call.rows[0] === undefined ? undefined : resource.title(call.rows[0])
    return {
      session,
      resource: resource.key,
      operation,
      ...(title === undefined ? {} : { label: title }),
      ids: call.ids,
      ...(call.input === undefined ? {} : { input: call.input }),
    }
  }

  async function write<R>(
    operation: ResourceAction,
    session: Session | undefined,
    call: ResourceCall,
    perform: () => Promise<R>,
  ): Promise<R> {
    const { approvals } = options
    return audited(options.audit, entryOf(operation, session, call), () =>
      approvals ? approvals.executeWrite(resource, operation, call, { session }, perform) : perform(),
    )
  }

  async function refusedWrite(
    operation: ResourceAction,
    session: Session | undefined,
    call: ResourceCall,
    check: () => void,
  ) {
    try {
      check()
    } catch (error) {
      await options.audit?.record({
        ...entryOf(operation, session, call),
        ...auditOutcomeOf(error),
      })
      throw error
    }
  }

  return { write, refusedWrite }
}
