import type { Action, ActionRunOptions, ActionTarget } from "../action/action.ts"
import { ActionTargetKind } from "../core/constants.ts"
import type { Audit } from "../audit/audit.ts"
import { audited } from "../audit/audited.ts"
import { canGate, type ApprovalSource } from "./approval.ts"

/**
 * What a governed run adds to `ActionRunOptions`: the app's approvals and audit log, each optional. A source that only
 * reads the backend's approvals (`restApprovals`) gates nothing here: the backend holds the call and answers so.
 */
export type GovernedRunOptions = ActionRunOptions & {
  approvals?: ApprovalSource | undefined
  audit?: Audit | undefined
}

function idsOf<T, I, R>(action: Action<T, I, R>, target: ActionTarget<T>): string[] | undefined {
  const resource = action.options.resource
  if (!resource || target.kind === ActionTargetKind.none || target.kind === ActionTargetKind.query) return undefined
  return action.rowsOf(target).map((row) => resource.idKey(resource.idOf(row)))
}

/**
 * Runs an action through the app's approvals (a covered call waits for a person) and records it in the audit log:
 * done, refused, failed or waiting for approval, with who asked. Without either it is `action.execute`.
 */
export function executeAction<T, I, R>(
  action: Action<T, I, R>,
  target: ActionTarget<T>,
  input: I,
  { approvals, audit, ...run }: GovernedRunOptions = {},
): Promise<R> {
  const execute = () =>
    approvals && canGate(approvals) ? approvals.execute(action, target, input, run) : action.execute(target, input, run)
  if (!audit) return execute()
  const resource = action.options.resource?.key
  const ids = idsOf(action, target)
  return audited(
    audit,
    {
      session: run.session,
      operation: action.id,
      label: action.labelFor(target.kind === ActionTargetKind.row ? target.row : undefined),
      ...(resource === undefined ? {} : { resource }),
      ...(ids === undefined ? {} : { ids }),
      input,
    },
    execute,
  )
}
