import type { Action, ActionRunOptions, ActionTarget, AnyAction } from "../action/action.ts"
import { assumeType } from "../core/assume.ts"
import { ActionTargetKind } from "../core/constants.ts"
import type { CallContext, CheckContext } from "../core/contracts.ts"
import { isFunction, isString } from "../core/guards.ts"
import { clause, refuse, toAllowed, unavailableError, type Allowed, type Refusal } from "../core/refusal.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import { packageText } from "../i18n/app-locale.ts"
import { refusalIn, resolveText, type Locale, type MessageValues, type Text, type TextRefusal } from "../i18n/locale.ts"
import { actorsOf, ActorKind, type Actor } from "../session/actor.ts"
import { inTenant, tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { AuditOutcome, type Audit } from "../audit/audit.ts"
import { callKey, coversCall, day, idsOf, namesAction, rowsOf } from "./approval-call.ts"
import { askedBy, checkPerson, currentTarget, isOwnCall, isSameCall } from "./approval-checks.ts"
import { ApprovalStatus, pendingRefusal, rejectedRefusal } from "./approval-refusal.ts"
import {
  memoryApprovalStore,
  statusesOf,
  type Approval,
  type ApprovalCall,
  type ApprovalOutcome,
  type ApprovalQuery,
  type ApprovalStore,
} from "./approval-store.ts"

export { memoryApprovalStore, type Approval, type ApprovalOutcome, type ApprovalQuery, type ApprovalStore }

const background: CallContext = { signal: new AbortController().signal }

export const ApprovalDecision = { approve: "approve", reject: "reject" } as const
export type ApprovalDecision = (typeof ApprovalDecision)[keyof typeof ApprovalDecision]

/** What a rule's `when` reads: the call, who makes it, and the rows it runs on. */
export type ApprovalRequest = {
  readonly action: string
  readonly resource: string | undefined
  readonly actors: readonly Actor[]
  /** The first actor is an agent. */
  readonly agent: boolean
  readonly input: unknown
  readonly rows: readonly unknown[]
  readonly session: Session | undefined
}

export type ApprovalAnswer = boolean | Refusal | TextRefusal

export type ApprovalRule = {
  /** The actions it covers, by definition or id. */
  readonly actions: readonly (AnyAction | string)[]
  /** Which calls need a person: every one by default. `({ agent }) => agent`, `({ input }) => amountOf(input) > 500`. */
  readonly when?: ((request: ApprovalRequest) => boolean) | undefined
  /** Who may decide; any person by default. Agents never decide. */
  readonly approvers?: ((session: Session | undefined, approval: Approval) => ApprovalAnswer) | undefined
  /** A person who asked with no agent between may decide their own call. Default false: it takes someone else. */
  readonly selfApproval?: boolean | undefined
  /** Why it needs a person, shown with the approval: "Refunds over 500 € need a second person." */
  readonly reason?: Text | undefined
  /** How long a decision may take, in milliseconds. Default the definition's. */
  readonly expiresIn?: number | undefined
}

export type ApprovalsOptions = {
  /** Names its queries: `approvals` by default. */
  id?: string | undefined
  rules: readonly ApprovalRule[]
  /** Default `memoryApprovalStore()`. */
  store?: ApprovalStore | undefined
  /** Default 24 hours. */
  expiresIn?: number | undefined
  /** Records each request and decision. */
  audit?: Audit | undefined
  /**
   * The session of whoever asked, as it is now: its permissions are asked again before an approved call runs. Default:
   * the one that asked, while this page or process still has it. Needed with a store that outlives it.
   */
  requesterSession?:
    | ((approval: Approval, context: CallContext) => Session | undefined | Promise<Session | undefined>)
    | undefined
  /** Default `Date.now`. */
  now?: (() => number) | undefined
}

export type ApprovalDecideOptions = {
  /** Who decides. */
  session: Session | undefined
  /** The `key` of the approval the person read: a stored call that isn't that one any more is refused. */
  key?: string | undefined
  /** The requester's session as it is now, when the caller has it; another's is ignored. */
  requester?: Session | undefined
  note?: string | undefined
  signal?: AbortSignal | undefined
  /** The refusals' language. Default the app's. */
  locale?: Locale | undefined
}

/** What the approval inbox reads and decides through: `defineApprovals(…)` itself, or `restApprovals(…)`. */
export type ApprovalSource = {
  readonly id: string
  /** Newest first, of the tenant of `context.session`. */
  list(query: ApprovalQuery, context: CallContext): Promise<readonly Approval[]>
  decide(id: string, decision: ApprovalDecision, options: ApprovalDecideOptions): Promise<Approval>
  /** Whether the session may decide `approval`; a source that can't tell answers `true` and its `decide` refuses. */
  checkDecision(approval: Approval, context?: CheckContext): Allowed
  /** The action an approval runs, to refresh its resources once it ran. */
  actionOf?: ((approval: Approval) => AnyAction | undefined) | undefined
  subscribe?: ((listener: () => void) => () => void) | undefined
}

export type Approvals = ApprovalSource & {
  readonly options: ApprovalsOptions
  readonly store: ApprovalStore
  /** The rule a call falls under, or `undefined` when it runs without a person. */
  ruleFor(request: ApprovalRequest): ApprovalRule | undefined
  /**
   * Runs the action, or asks a person first: a call a rule covers rejects with an `ApprovalRefusedError`
   * (`because: approval-pending`) until someone approves it and it ran. Approving runs it once; the requester's next
   * identical call resolves with that run's result, and a rejected one rejects with `approval-rejected`.
   */
  execute<T, I, R>(action: Action<T, I, R>, target: ActionTarget<T>, input: I, options?: ActionRunOptions): Promise<R>
}

/** Whether `source` holds calls itself, as `defineApprovals` does, rather than reading a backend that does. */
export function canGate(source: ApprovalSource): source is Approvals {
  return "execute" in source && isFunction(source.execute)
}

/**
 * Which calls wait for a person, and who decides: a rule covers actions, for every caller or those its `when` picks (an
 * agent, an amount). A covered call is stored as pending with the action's `preview` and rejected with a structured
 * refusal until a person approves it; then it runs once. Approving checks it all again: that the requester may still
 * do it, that the records haven't changed since, and that it's the call the person read. One nobody decides expires
 * after `expiresIn`.
 */
export function defineApprovals(options: ApprovalsOptions): Approvals {
  const store = options.store ?? memoryApprovalStore()
  const now = options.now ?? Date.now
  const id = options.id ?? "approvals"
  const known = new Map<string, AnyAction>()
  const asked = new Map<string, Session | undefined>()
  for (const rule of options.rules)
    for (const action of rule.actions) if (!isString(action)) known.set(action.id, action)

  const ruleFor = (request: ApprovalRequest) => options.rules.find((rule) => coversCall(rule, request))
  const ruleOf = (approval: Approval) => options.rules.find((rule) => namesAction(rule, approval.action))
  const instant = (at: number) => new Date(at).toISOString()
  const isOpen = (approval: Approval) => Date.parse(approval.expiresAt) > now()

  const record = (approval: Approval, outcome: AuditOutcome, actors: readonly Actor[], detail?: string) =>
    options.audit?.record(
      {
        actors,
        tenant: approval.tenant,
        resource: approval.resource,
        operation: approval.operation ?? approval.action,
        label: approval.label,
        ids: approval.ids,
        input: approval.input,
        outcome,
        approval: approval.id,
        ...(detail === undefined ? {} : { detail }),
      },
      background,
    ) ?? Promise.resolve()

  async function expire(approval: Approval, context: CallContext): Promise<Approval> {
    const expired: Approval = { ...approval, status: ApprovalStatus.expired }
    await store.transition(approval.id, ApprovalStatus.pending, expired, context)
    asked.delete(approval.id)
    return (await store.get(approval.id, context)) ?? expired
  }

  const settle = (approval: Approval, context: CallContext): Promise<Approval> =>
    approval.status !== ApprovalStatus.pending || isOpen(approval)
      ? Promise.resolve(approval)
      : expire(approval, context)

  /** What a decided call answers its requester with, once; `undefined` when it has to ask again. */
  async function answered(existing: Approval, context: CallContext, locale: Locale | undefined) {
    if (existing.delivered === true || existing.status === ApprovalStatus.expired) return undefined
    const { outcome } = existing
    if (existing.status === ApprovalStatus.approved && outcome === undefined) {
      if (isOpen(existing)) throw pendingRefusal(existing, locale)
      return undefined
    }
    await store.transition(existing.id, existing.status, { ...existing, delivered: true }, context)
    if (existing.status === ApprovalStatus.rejected) throw rejectedRefusal(existing, locale)
    if (outcome?.ok === false) throw unavailableError(existing.action, outcome.message)
    return outcome
  }

  async function gate<R>(
    call: ApprovalCall,
    rule: ApprovalRule,
    session: Session | undefined,
    locale: Locale | undefined,
  ): Promise<R> {
    const context: CallContext = { signal: new AbortController().signal, session }
    const actors = actorsOf(session)
    const tenant = tenantOf(session)
    const { preview: previewOf, ...stored } = call
    const key = callKey({ ...stored, tenant, requestedBy: actors })
    const found = await store.find(key, context)
    const existing = found === undefined ? undefined : await settle(found, context)
    if (existing?.status === ApprovalStatus.pending) {
      asked.set(existing.id, session)
      throw pendingRefusal(existing, locale)
    }
    const outcome = existing === undefined ? undefined : await answered(existing, context, locale)
    // Workaround: the stored result is what this call's own run resolved with, kept as JSON by the store.
    if (outcome?.ok === true) return assumeType<R>(outcome.result)
    const preview = previewOf ? await previewOf().catch(() => undefined) : undefined
    const at = now()
    const reason = resolveText(rule.reason, locale)
    const approval: Approval = {
      ...stored,
      id: idempotencyKey(),
      key,
      status: ApprovalStatus.pending,
      requestedAt: instant(at),
      expiresAt: instant(at + (rule.expiresIn ?? options.expiresIn ?? day)),
      requestedBy: actors,
      ...(tenant === undefined ? {} : { tenant }),
      ...(reason === undefined ? {} : { reason }),
      ...(preview === undefined ? {} : { preview }),
    }
    await store.add(approval, context)
    asked.set(approval.id, session)
    throw pendingRefusal(approval, locale)
  }

  function checkDecision(approval: Approval, context: CheckContext = {}, locale?: Locale): Allowed {
    const { session } = context
    const person = checkPerson(session, locale)
    if (person !== true) return person
    if (!inTenant(session, approval.tenant))
      return refuse(packageText("governance.noApproval", { id: approval.id }, locale))
    const rule = ruleOf(approval)
    if (rule?.selfApproval !== true && isOwnCall(approval, session))
      return refuse(packageText("governance.ownRequest", undefined, locale))
    return toAllowed(
      refusalIn(rule?.approvers?.(session, approval), locale),
      context.notAllowed ?? packageText("governance.notApprover", undefined, locale),
    )
  }

  async function checkRequester(
    approval: Approval,
    action: AnyAction,
    target: ActionTarget<unknown>,
    given: ApprovalDecideOptions,
    context: CallContext,
  ): Promise<Allowed> {
    if (approval.requestedBy.length === 0) return action.check(target)
    const own = given.requester !== undefined && askedBy(approval, given.requester) ? given.requester : undefined
    const session = own ?? (await options.requesterSession?.(approval, context)) ?? asked.get(approval.id)
    if (session === undefined) return refuse(packageText("governance.requesterUnknown", undefined, given.locale))
    const allowed = action.check(target, {
      session,
      notAllowed: packageText("notAllowed", undefined, given.locale),
    })
    return allowed === true
      ? true
      : refuse(packageText("governance.requesterRefused", { reason: clause(allowed.reason) }, given.locale))
  }

  /** The call ready to run, or why it doesn't any more: that approval is then spent, and the requester asks again. */
  async function prepared(approval: Approval, given: ApprovalDecideOptions, context: CallContext) {
    const { locale } = given
    const action = known.get(approval.action)
    if (!action) throw unavailableError(ApprovalDecision.approve, packageText("governance.noRunner", undefined, locale))
    const target = await currentTarget(action, approval, context)
    const allowed =
      target === undefined
        ? refuse(packageText("governance.changed", undefined, locale))
        : await checkRequester(approval, action, target, given, context)
    if (allowed !== true) {
      await expire(approval, context)
      await record(approval, AuditOutcome.refused, actorsOf(given.session), allowed.reason)
      throw unavailableError(ApprovalDecision.approve, allowed.reason)
    }
    return () => action.execute(target ?? approval.target, approval.input, { session: given.session, approved: true })
  }

  async function decide(
    approvalId: string,
    decision: ApprovalDecision,
    given: ApprovalDecideOptions,
  ): Promise<Approval> {
    const { session, locale } = given
    const context: CallContext = { signal: given.signal ?? new AbortController().signal, session }
    const refuseWith = (key: string, values?: MessageValues) =>
      unavailableError(decision, packageText(`governance.${key}`, values, locale))
    const stored = await store.get(approvalId, context)
    if (!stored || !inTenant(session, stored.tenant)) throw refuseWith("noApproval", { id: approvalId })
    const current = await settle(stored, context)
    const target = decision === ApprovalDecision.approve ? ApprovalStatus.approved : ApprovalStatus.rejected
    if (current.status === target) return current
    if (current.status !== ApprovalStatus.pending) throw refuseWith("decided", { status: current.status })
    const allowed = checkDecision(current, { session }, locale)
    if (allowed !== true) throw unavailableError(decision, allowed.reason)
    if (!isSameCall(current, given.key)) throw refuseWith("altered")
    const run = decision === ApprovalDecision.approve ? await prepared(current, given, context) : undefined
    const decidedBy = actorsOf(session)
    const decided: Approval = {
      ...current,
      status: target,
      decidedBy,
      decidedAt: instant(now()),
      ...(given.note === undefined ? {} : { note: given.note }),
    }
    if (!(await store.transition(current.id, ApprovalStatus.pending, decided, context))) {
      const raced = await store.get(current.id, context)
      if (raced?.status === target) return raced
      throw refuseWith("decided", { status: raced?.status ?? current.status })
    }
    asked.delete(current.id)
    if (!run) {
      await record(decided, AuditOutcome.rejected, decidedBy, given.note)
      return decided
    }
    const outcome = await run().then(
      (result): ApprovalOutcome => (result === undefined ? { ok: true } : { ok: true, result }),
      (error: unknown): ApprovalOutcome => ({
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      }),
    )
    const ran: Approval = { ...decided, outcome }
    await store.transition(current.id, ApprovalStatus.approved, ran, context)
    await record(ran, AuditOutcome.approved, decidedBy, outcome.ok ? undefined : outcome.message)
    return ran
  }

  return {
    id,
    options,
    store,
    ruleFor,
    checkDecision: (approval, context) => checkDecision(approval, context),
    decide,
    actionOf: (approval) => known.get(approval.action),
    async list({ status }, context) {
      const rows = (await store.list({}, context)).filter((row) => inTenant(context.session, row.tenant))
      const settled = await Promise.all(rows.map((row) => settle(row, context)))
      const statuses = statusesOf(status)
      return statuses === undefined ? settled : settled.filter((row) => statuses.includes(row.status))
    },
    ...(store.subscribe ? { subscribe: store.subscribe } : {}),
    async execute(action, target, input, run = {}) {
      const session = run.session
      const resource = action.options.resource
      const actors = actorsOf(session)
      const request: ApprovalRequest = {
        action: action.id,
        resource: resource?.key,
        actors,
        agent: actors[0]?.kind === ActorKind.agent,
        input,
        rows: rowsOf(target),
        session,
      }
      const rule = run.approved === true ? undefined : ruleFor(request)
      if (!rule) return action.execute(target, input, run)
      if (session !== undefined) {
        const allowed = action.check(target, { session, notAllowed: run.notAllowed })
        if (allowed !== true) throw unavailableError(action.id, allowed.reason)
      }
      known.set(action.id, action)
      const label = action.labelFor(target.kind === ActionTargetKind.row ? target.row : undefined)
      const preview = action.previews ? () => action.preview(target, input, run) : undefined
      return gate(
        {
          action: action.id,
          label,
          ...(resource === undefined ? {} : { resource: resource.key }),
          ids: idsOf(target, resource),
          target,
          input,
          ...(preview === undefined ? {} : { preview }),
        },
        rule,
        session,
        action.locale,
      )
    },
  }
}
