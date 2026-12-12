import { RefusalKind } from "../core/constants.ts"
import { isOneOf, isRecord, isString, valuesOf } from "../core/guards.ts"
import { AppActionRefusedError, clause } from "../core/refusal.ts"
import { packageText } from "../i18n/app-locale.ts"
import type { Locale } from "../i18n/locale.ts"

/** Where an approval stands. `approved` holds the run's outcome once it ran. */
export const ApprovalStatus = {
  pending: "pending",
  approved: "approved",
  rejected: "rejected",
  expired: "expired",
} as const
export type ApprovalStatus = (typeof ApprovalStatus)[keyof typeof ApprovalStatus]

/** Why a call that needs approval didn't run, for an agent or code to read without parsing the message. */
export const RefusalCause = { approvalPending: "approval-pending", approvalRejected: "approval-rejected" } as const
export type RefusalCause = (typeof RefusalCause)[keyof typeof RefusalCause]

/** Which approval a refusal is about, and until when it can be decided. */
export type ApprovalTicket = {
  readonly id: string
  readonly status: ApprovalStatus
  /** An ISO instant. */
  readonly expiresAt: string
}

/** A call that needs approval and didn't run: pending, or rejected. `approval` says which and until when. */
export class ApprovalRefusedError extends AppActionRefusedError {
  readonly because: RefusalCause
  readonly approval: ApprovalTicket

  constructor(
    action: string,
    kind: RefusalKind,
    text: string,
    reason: string,
    because: RefusalCause,
    approval: ApprovalTicket,
  ) {
    super(action, kind, text, reason)
    this.because = because
    this.approval = { id: approval.id, status: approval.status, expiresAt: approval.expiresAt }
  }

  override toJSON() {
    return { ...super.toJSON(), text: this.text, because: this.because, approval: this.approval }
  }
}

export function isApprovalRefusal(error: unknown): error is ApprovalRefusedError {
  return error instanceof ApprovalRefusedError
}

const kinds = valuesOf(RefusalKind)
const causes = valuesOf(RefusalCause)
const statuses = valuesOf(ApprovalStatus)

/** The `ApprovalRefusedError` a server sent as JSON (`toJSON`'s shape), or `undefined` for any other body. */
export function approvalRefusalOf(body: unknown): ApprovalRefusedError | undefined {
  if (!isRecord(body) || !isString(body.action) || !isOneOf(kinds, body.code) || !isOneOf(causes, body.because))
    return undefined
  const approval = body.approval
  if (
    !isRecord(approval) ||
    !isString(approval.id) ||
    !isOneOf(statuses, approval.status) ||
    !isString(approval.expiresAt)
  )
    return undefined
  const text = isString(body.text) ? body.text : isString(body.message) ? body.message : body.action
  const reason = isString(body.reason) ? body.reason : ""
  return new ApprovalRefusedError(body.action, body.code, text, reason, body.because, {
    id: approval.id,
    status: approval.status,
    expiresAt: approval.expiresAt,
  })
}

/** The refusal of a call that waits for `approval`, or that someone approved and is running, worded in `locale`. */
export function pendingRefusal(approval: ApprovalTicket & { readonly action: string }, locale?: Locale) {
  const running = approval.status === ApprovalStatus.approved
  const reason = packageText(running ? "governance.running" : "governance.awaiting", undefined, locale)
  const text = packageText("refusal.unavailable", { action: approval.action, reason }, locale)
  return new ApprovalRefusedError(
    approval.action,
    RefusalKind.unavailable,
    text,
    reason,
    RefusalCause.approvalPending,
    approval,
  )
}

/** The refusal of a call a person rejected, with their note. */
export function rejectedRefusal(
  approval: ApprovalTicket & { readonly action: string; readonly note?: string | undefined },
  locale?: Locale,
) {
  const reason = clause(
    approval.note === undefined
      ? packageText("governance.rejected", undefined, locale)
      : packageText("governance.rejectedNote", { note: approval.note }, locale),
  )
  const text = packageText("refusal.refusedBecause", { action: approval.action, reason }, locale)
  return new ApprovalRefusedError(
    approval.action,
    RefusalKind.refused,
    text,
    reason,
    RefusalCause.approvalRejected,
    approval,
  )
}
