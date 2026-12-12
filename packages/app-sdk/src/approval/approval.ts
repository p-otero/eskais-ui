import type { Action, ActionRunOptions, ActionTarget, AnyAction } from "../action/action.ts"
import { assumeType } from "../core/assume.ts"
import { ActionTargetKind, ResourceAction, TargetKind } from "../core/constants.ts"
import type { CallContext, CheckContext } from "../core/contracts.ts"
import { isRecord, isString } from "../core/guards.ts"
import { refuse, toAllowed, unavailableError, type Allowed, type Refusal } from "../core/refusal.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import { packageText } from "../i18n/app-locale.ts"
import { refusalIn, resolveText, type Locale, type Text, type TextRefusal } from "../i18n/locale.ts"
import type { AnyResource } from "../resource/resource.ts"
import { actorsOf, ActorKind, type Actor } from "../session/actor.ts"
import { tenantOf } from "../session/scope.ts"
import type { Session } from "../session/session.ts"
import { AuditOutcome, type Audit } from "../audit/audit.ts"
import { coversCall, day, idsOf, nobody, rowsOf, stable } from "./approval-call.ts"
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

export const ApprovalDecision = { approve: "approved", reject: "rejected" } as const
export type ApprovalDecision = (typeof ApprovalDecision)[keyof typeof ApprovalDecision]

/** What a rule's `when` reads: the call, who makes it, and the rows it runs on. */
export type ApprovalRequest = {
  readonly action: string
  readonly resource: string | undefined
  readonly operation: string | undefined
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
  readonly actions?: readonly (AnyAction | string)[] | undefined
  /** The resource whose own writes it covers, with `operations`. */
  readonly resource?: AnyResource | undefined
  /** Default every write: `create`, `update`, `remove` and `restore`. */
  readonly operations?: readonly ResourceAction[] | undefined
  /** Which calls need a person: every one by default. `({ agent }) => agent`, `({ input }) => amountOf(input) > 500`. */
  readonly when?: ((request: ApprovalRequest) => boolean) | undefined
  /** Who may decide; any person by default. Agents never decide. */
  readonly approvers?: ((session: Session | undefined, approval: Approval) => ApprovalAnswer) | undefined
  /** Why it needs a person, shown with the approval: "Refunds over 500 € need a second person." */
  readonly reason?: Text | undefined
  /** How long a decision may take, in milliseconds. Default the definition's. */
  readonly expiresIn?: number | undefined
}

export type ApprovalOptions = {
  /** Names its queries: `approvals` by default. */
  id?: string | undefined
  rules: readonly ApprovalRule[]
  /** Default `memoryApprovalStore()`. */
  store?: ApprovalStore | undefined
  /** Default 24 hours. */
  expiresIn?: number | undefined
  /** Records each request and decision. */
  audit?: Audit | undefined
  /** Default `Date.now`. */
  now?: (() => number) | undefined
}

export type ApprovalDecideOptions = {
  session: Session | undefined
  note?: string | undefined
  signal?: AbortSignal | undefined
  /** The refusals' language. Default the app's. */
  locale?: Locale | undefined
}

/** What the approval inbox reads and decides through: `defineApproval(…)` itself, or `restApprovals(…)`. */
export type ApprovalSource = {
  readonly id: string
  list(query: ApprovalQuery, context: CallContext): Promise<readonly Approval[]>
  decide(id: string, decision: ApprovalDecision, options: ApprovalDecideOptions): Promise<Approval>
  /** Whether the session may decide `approval`; a source that can't tell answers `true` and its `decide` refuses. */
  checkDecision(approval: Approval, context?: CheckContext): Allowed
  /** The action an approval runs, to refresh its resources once it ran. */
  actionOf?: ((approval: Approval) => AnyAction | undefined) | undefined
  subscribe?: ((listener: () => void) => () => void) | undefined
}

export type ResourceCall = {
  readonly ids: readonly string[]
  readonly input?: unknown
  readonly rows: readonly unknown[]
}

export type Approvals = ApprovalSource & {
  readonly options: ApprovalOptions
  readonly store: ApprovalStore
  /** The rule a call falls under, or `undefined` when it runs without a person. */
  ruleFor(request: ApprovalRequest): ApprovalRule | undefined
  /**
   * Runs the action, or asks a person first: a call a rule covers rejects with an `ApprovalRefusedError`
   * (`because: approval-pending`) until someone approves it. Approving runs it once; the requester's next identical
   * call resolves with that run's result, and a rejected one rejects with `approval-rejected`.
   */
  execute<T, I, R>(action: Action<T, I, R>, target: ActionTarget<T>, input: I, options?: ActionRunOptions): Promise<R>
  /** A resource's own write (`resourceHandler`'s): `run` when no rule covers it, else as `execute`. */
  executeWrite<R>(
    resource: AnyResource,
    operation: ResourceAction,
    call: ResourceCall,
    options: ActionRunOptions,
    run: () => Promise<R>,
  ): Promise<R>
}

/**
 * Which calls need a person's approval before they run, and who may give it. A rule covers actions (by definition or
 * id) or a resource's own writes, for every caller or those its `when` picks: an agent, an amount over a threshold.
 * A covered call is stored as pending, with the action's `preview`, and rejected with a structured refusal until a
 * person approves or rejects it; then it runs once. Pending approvals expire after `expiresIn`.
 */
export function defineApproval(options: ApprovalOptions): Approvals {
  const store = options.store ?? memoryApprovalStore()
  const now = options.now ?? Date.now
  const id = options.id ?? "approvals"
  const known = new Map<string, AnyAction>()
  for (const rule of options.rules)
    for (const action of rule.actions ?? []) if (!isString(action)) known.set(action.id, action)

  const ruleFor = (request: ApprovalRequest) => options.rules.find((rule) => coversCall(rule, request))
  const ruleOf = (approval: Approval) =>
    options.rules.find(
      (rule) =>
        rule.actions?.some((action) => (isString(action) ? action : action.id) === approval.action) === true ||
        (rule.resource !== undefined && approval.operation !== undefined && rule.resource.key === approval.resource),
    )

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
      nobody,
    ) ?? Promise.resolve()

  async function settle(approval: Approval, context: CallContext): Promise<Approval> {
    if (approval.status !== ApprovalStatus.pending || approval.expiresAt > now()) return approval
    const expired: Approval = { ...approval, status: ApprovalStatus.expired }
    await store.transition(approval.id, ApprovalStatus.pending, expired, context)
    return (await store.get(approval.id, context)) ?? expired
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
    const key = stable([
      call.action,
      tenant ?? null,
      call.ids,
      call.input ?? null,
      actors.map((actor) => `${actor.kind}:${actor.id}`),
    ])
    const found = await store.find(key, context)
    const existing = found === undefined ? undefined : await settle(found, context)
    if (existing?.status === ApprovalStatus.pending) throw pendingRefusal(existing, locale)
    if (existing !== undefined && existing.delivered !== true && existing.status !== ApprovalStatus.expired) {
      await store.transition(existing.id, existing.status, { ...existing, delivered: true }, context)
      if (existing.status === ApprovalStatus.rejected) throw rejectedRefusal(existing, locale)
      const outcome = existing.outcome
      if (outcome?.ok === true) {
        // Workaround: the stored result is what this call's own run resolved with, kept as JSON by the store.
        return assumeType<R>(outcome.result)
      }
      if (outcome !== undefined) throw unavailableError(call.action, outcome.message)
    }
    const preview = call.preview ? await call.preview().catch(() => undefined) : undefined
    const at = now()
    const { preview: _preview, ...stored } = call
    const reason = resolveText(rule.reason, locale)
    const approval: Approval = {
      ...stored,
      id: idempotencyKey(),
      key,
      status: ApprovalStatus.pending,
      requestedAt: at,
      expiresAt: at + (rule.expiresIn ?? options.expiresIn ?? day),
      requestedBy: actors,
      ...(tenant === undefined ? {} : { tenant }),
      ...(reason === undefined ? {} : { reason }),
      ...(preview === undefined ? {} : { preview }),
    }
    await store.add(approval, context)
    throw pendingRefusal(approval, locale)
  }

  const resources = new Map<string, AnyResource>()
  for (const rule of options.rules) if (rule.resource) resources.set(rule.resource.key, rule.resource)

  async function runApproved(approval: Approval, session: Session | undefined): Promise<unknown> {
    const context = { session, approved: true }
    const action = known.get(approval.action)
    if (action) {
      return action.execute(approval.target, approval.input, context)
    }
    const resource = approval.resource === undefined ? undefined : resources.get(approval.resource)
    if (!resource) throw unavailableError(approval.action, packageText("governance.noRunner", undefined))
    const call: CallContext = { signal: new AbortController().signal, session }
    const [first] = approval.ids
    if (approval.operation === ResourceAction.create)
      return resource.service.create(isRecord(approval.input) ? approval.input : {}, call)
    if (approval.operation === ResourceAction.update && first !== undefined)
      return resource.service.update(resource.parseId(first), isRecord(approval.input) ? approval.input : {}, call)
    const ids = approval.ids.map((raw): unknown => resource.parseId(raw))
    if (approval.operation === ResourceAction.remove)
      return resource.service.remove({ kind: TargetKind.ids, ids }, call)
    const restore = resource.service.restore
    if (approval.operation === ResourceAction.restore && restore)
      return restore.call(resource.service, { kind: TargetKind.ids, ids }, call)
    throw unavailableError(approval.action, packageText("governance.noRunner", undefined))
  }

  function checkDecision(approval: Approval, context: CheckContext = {}, locale?: Locale): Allowed {
    const { session } = context
    const [first] = actorsOf(session)
    if (first?.kind !== ActorKind.person) return refuse(packageText("governance.needsPerson", undefined, locale))
    const answer = ruleOf(approval)?.approvers?.(session, approval)
    return toAllowed(
      refusalIn(answer, locale),
      context.notAllowed ?? packageText("governance.notApprover", undefined, locale),
    )
  }

  async function decide(
    approvalId: string,
    decision: ApprovalDecision,
    given: ApprovalDecideOptions,
  ): Promise<Approval> {
    const { session, locale } = given
    const verb = decision === ApprovalDecision.approve ? "approve" : "reject"
    const context: CallContext = { signal: given.signal ?? new AbortController().signal, session }
    const stored = await store.get(approvalId, context)
    if (!stored) throw unavailableError(verb, packageText("governance.noApproval", { id: approvalId }, locale))
    const current = await settle(stored, context)
    const target = decision === ApprovalDecision.approve ? ApprovalStatus.approved : ApprovalStatus.rejected
    if (current.status === target) return current
    if (current.status !== ApprovalStatus.pending)
      throw unavailableError(verb, packageText("governance.decided", { status: current.status }, locale))
    const allowed = checkDecision(current, { session }, locale)
    if (allowed !== true) throw unavailableError(verb, allowed.reason)
    const decidedBy = actorsOf(session)
    const decided: Approval = {
      ...current,
      status: target,
      decidedBy,
      decidedAt: now(),
      ...(given.note === undefined ? {} : { note: given.note }),
    }
    if (!(await store.transition(current.id, ApprovalStatus.pending, decided, context))) {
      const raced = await store.get(current.id, context)
      if (raced?.status === target) return raced
      throw unavailableError(
        verb,
        packageText("governance.decided", { status: raced?.status ?? current.status }, locale),
      )
    }
    if (target === ApprovalStatus.rejected) {
      await record(decided, AuditOutcome.rejected, decidedBy, given.note)
      return decided
    }
    let outcome: ApprovalOutcome
    try {
      const result = await runApproved(decided, session)
      outcome = result === undefined ? { ok: true } : { ok: true, result }
    } catch (error) {
      outcome = { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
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
    async list(query, context) {
      const rows = await store.list({}, context)
      const settled = await Promise.all(rows.map((row) => settle(row, context)))
      const statuses = statusesOf(query.status)
      return settled.filter(
        (row) =>
          (statuses === undefined || statuses.includes(row.status)) &&
          (query.tenant === undefined || row.tenant === query.tenant),
      )
    },
    ...(store.subscribe ? { subscribe: store.subscribe } : {}),
    async execute(action, target, input, run = {}) {
      const session = run.session
      const resource = action.options.resource
      const actors = actorsOf(session)
      const request: ApprovalRequest = {
        action: action.id,
        resource: resource?.key,
        operation: undefined,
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
    async executeWrite(resource, operation, call, run, perform) {
      const session = run.session
      const actors = actorsOf(session)
      const action = `${resource.key}.${operation}`
      const rule = ruleFor({
        action,
        resource: resource.key,
        operation,
        actors,
        agent: actors[0]?.kind === ActorKind.agent,
        input: call.input,
        rows: call.rows,
        session,
      })
      if (!rule) return perform()
      resources.set(resource.key, resource)
      const title = call.rows[0] === undefined ? undefined : resource.title(call.rows[0])
      return gate(
        {
          action,
          label: title === undefined ? action : `${action} · ${title}`,
          resource: resource.key,
          operation,
          ids: call.ids,
          target: { kind: ActionTargetKind.none },
          input: call.input,
        },
        rule,
        session,
        undefined,
      )
    },
  }
}
