import { assumeType } from "../core/assume.ts"
import { RefusalKind } from "../core/constants.ts"
import type { DataLabels } from "../core/data-labels.ts"
import { isRecord, isString } from "../core/guards.ts"
import { refusedError, toAllowed, unavailableError } from "../core/refusal.ts"
import { defineDraft } from "../draft/draft.ts"
import { dataLabelsOf } from "../i18n/labels.ts"
import { localeOr } from "../i18n/app-locale.ts"
import { lookup, refusalIn, resolveText } from "../i18n/locale.ts"
import { fieldsSchema } from "../resource/form-schema.ts"
import { valueAt } from "../services/memory-query.ts"
import { isValidationFailure, issuePath, validate } from "../resource/schema.ts"
import { withConsents } from "../consent/consent.ts"
import {
  FlowStatus,
  FlowStepState,
  type FieldIssue,
  type Flow,
  type FlowMove,
  type FlowOptions,
  type FlowProgress,
  type FlowRefusal,
  type FlowRun,
  type FlowOpenOptions,
  type FlowSnapshot,
  type FlowStepOptions,
} from "./flow-types.ts"

function refusal(kind: RefusalKind, reason: string, issues: readonly FieldIssue[] = []): FlowRefusal {
  return { allowed: false, reason, kind, issues }
}

const issueSentence = (issues: readonly FieldIssue[]) =>
  issues.map((issue) => (issue.path === "" ? issue.message : `${issue.path}: ${issue.message}`)).join("; ")

/** Tagged like `action-refusal`'s errors. */
export function flowRefusalError(action: string, move: FlowRefusal) {
  return move.kind === RefusalKind.refused ? refusedError(action, move.reason) : unavailableError(action, move.reason)
}

export function defineFlow<V>(options: FlowOptions<V>): Flow<V> {
  const flow: Flow<V> = {
    id: options.id,
    options,
    open: (given) => openFlow(flow, given),
    start: (given) => openFlow(flow, given),
    stepSchema: (step) => stepSchemaOf(options, step),
  }
  return flow
}

function stepSchemaOf<V>(options: FlowOptions<V>, id: string) {
  const step = options.steps.find((candidate) => candidate.id === id)
  const base = step?.schema ?? (step?.fields ? fieldsSchema(options.schema, step.fields) : undefined)
  return withConsents(base, step?.consents ?? [])
}

function openFlow<V>(flow: Flow<V>, given: FlowOpenOptions = {}): FlowRun<V> {
  const { options } = flow
  const { session } = given
  const locale = localeOr(given.locale)
  const labels: DataLabels = given.labels ?? dataLabelsOf(locale)
  const initial: Partial<V> = options.initial ?? {}
  const draft = defineDraft<FlowProgress<V>>({
    key: given.key === undefined ? `flow:${options.id}` : `flow:${options.id}:${given.key}`,
    ...(options.persist === undefined ? {} : { persist: options.persist }),
    ...(options.ttl === undefined ? {} : { ttl: options.ttl }),
    ...(options.flushOn === undefined ? {} : { flushOn: options.flushOn }),
    guard: options.guard ?? true,
  })
  const listeners = new Set<() => void>()
  const attached = new Set<() => void>()
  let values: Partial<V> = initial
  let step = options.steps[0]?.id ?? ""
  let status: FlowStatus = FlowStatus.editing
  let issues: readonly FieldIssue[] = []
  let refused: string | undefined
  let resumed: Date | undefined
  let checking: AbortController | undefined

  const applying = (current: Partial<V>) => options.steps.filter((candidate) => candidate.skip?.(current) !== true)
  const labelOf = (candidate: FlowStepOptions<V>) =>
    resolveText(candidate.label, locale) ?? lookup(locale, `flows.${options.id}.steps.${candidate.id}`) ?? candidate.id
  const descriptionOf = (candidate: FlowStepOptions<V>) =>
    resolveText(candidate.description, locale) ?? lookup(locale, `flows.${options.id}.descriptions.${candidate.id}`)

  function position(active: readonly FlowStepOptions<V>[]) {
    const found = active.findIndex((candidate) => candidate.id === step)
    if (found !== -1) return found
    const declared = options.steps.findIndex((candidate) => candidate.id === step)
    const before = active.findLastIndex(
      (candidate) => options.steps.findIndex((own) => own.id === candidate.id) < declared,
    )
    return Math.max(0, before)
  }

  function view(): FlowSnapshot<V> {
    const active = applying(values)
    const index = position(active)
    return {
      values,
      step: active[index]?.id ?? step,
      index,
      steps: active.map((candidate, at) => ({
        id: candidate.id,
        label: labelOf(candidate),
        description: descriptionOf(candidate),
        state: at < index ? FlowStepState.complete : at === index ? FlowStepState.current : FlowStepState.upcoming,
      })),
      first: index === 0,
      last: index === active.length - 1,
      status,
      issues,
      refusal: refused,
      resumed,
    }
  }

  let snapshot = view()
  const publish = () => {
    snapshot = view()
    for (const listener of listeners) listener()
  }

  const stored = (): Partial<V> => {
    const kept = { ...values }
    for (const field of options.forget ?? []) delete kept[field]
    return kept
  }
  const keep = () => {
    draft.setDirty(status !== FlowStatus.completed && JSON.stringify(values) !== JSON.stringify(initial))
    void draft.save({ values: stored(), step })
  }

  async function issuesOf(candidate: FlowStepOptions<V>): Promise<FieldIssue[]> {
    const consents = candidate.consents ?? []
    const own = consents.map((consent) => consent.field)
    const schema = candidate.schema ?? (candidate.fields ? fieldsSchema(options.schema, candidate.fields) : undefined)
    const result = schema ? await validate(schema, values) : undefined
    const found =
      result && isValidationFailure(result)
        ? result.issues
            .map((issue) => ({ path: issuePath(issue), message: issue.message }))
            .filter((issue) => !own.includes(issue.path))
        : []
    for (const consent of consents) {
      const answer = consent.check(valueAt(values, consent.field), { locale, labels })
      if (answer !== true) found.push({ path: consent.field, message: answer.reason })
    }
    return found
  }

  async function guarded(candidate: FlowStepOptions<V>, signal: AbortSignal) {
    if (!candidate.guard) return true
    const answer = await candidate.guard(values, { signal, session, locale })
    return toAllowed(refusalIn(answer, locale), labels.flow.refused)
  }

  const idle = (): FlowRefusal | undefined => {
    if (status === FlowStatus.completed) return refusal(RefusalKind.unavailable, labels.flow.completed)
    if (status !== FlowStatus.editing) return refusal(RefusalKind.unavailable, labels.flow.busy)
    return undefined
  }

  async function check(candidate: FlowStepOptions<V>): Promise<FlowMove> {
    const controller = new AbortController()
    checking = controller
    status = FlowStatus.checking
    issues = []
    refused = undefined
    publish()
    const settle = (move: FlowMove, found: readonly FieldIssue[] = [], why?: string) => {
      if (checking !== controller) return refusal(RefusalKind.unavailable, labels.flow.busy)
      checking = undefined
      status = FlowStatus.editing
      issues = found
      refused = why
      publish()
      return move
    }
    try {
      const found = await issuesOf(candidate)
      if (found.length > 0) return settle(refusal(RefusalKind.unavailable, issueSentence(found), found), found)
      const answer = await guarded(candidate, controller.signal)
      if (answer !== true) return settle(refusal(RefusalKind.refused, answer.reason), [], answer.reason)
      return settle(true)
    } catch (error) {
      settle(true)
      throw error
    }
  }

  async function next(): Promise<FlowMove> {
    const busy = idle()
    if (busy) return busy
    const active = applying(values)
    const index = position(active)
    const current = active[index]
    if (!current || index === active.length - 1) return refusal(RefusalKind.unavailable, labels.flow.lastStep)
    const checked = await check(current)
    if (checked !== true) return checked
    const after = applying(values)
    step = after[position(after) + 1]?.id ?? step
    keep()
    publish()
    return true
  }

  function back(): FlowMove {
    if (status === FlowStatus.completed) return refusal(RefusalKind.unavailable, labels.flow.completed)
    if (status === FlowStatus.completing) return refusal(RefusalKind.unavailable, labels.flow.busy)
    const active = applying(values)
    const index = position(active)
    if (index === 0) return refusal(RefusalKind.unavailable, labels.flow.firstStep)
    checking?.abort()
    checking = undefined
    status = FlowStatus.editing
    step = active[index - 1]?.id ?? step
    issues = []
    refused = undefined
    keep()
    publish()
    return true
  }

  async function goTo(target: string): Promise<FlowMove> {
    if (!options.steps.some((candidate) => candidate.id === target))
      return refusal(RefusalKind.unavailable, labels.flow.unknownStep(target))
    for (let moves = 0; moves <= options.steps.length; moves += 1) {
      const active = applying(values)
      const wanted = active.findIndex((candidate) => candidate.id === target)
      if (wanted === -1) return refusal(RefusalKind.unavailable, labels.flow.skippedStep(target))
      const index = position(active)
      if (wanted === index) return true
      if (wanted > index) {
        // oxlint-disable-next-line no-await-in-loop -- each step's guard runs only once the one before it passed
        const moved = await next()
        if (moved !== true) return moved
        continue
      }
      const busy = idle()
      if (busy) return busy
      step = target
      issues = []
      refused = undefined
      keep()
      publish()
      return true
    }
    return refusal(RefusalKind.unavailable, labels.flow.skippedStep(target))
  }

  const consentFields = options.steps.flatMap((candidate) => (candidate.consents ?? []).map((consent) => consent.field))
  const accepted = (): Record<string, unknown> =>
    Object.fromEntries(
      consentFields
        .map((field): [string, unknown] => [field, valueAt(values, field)])
        .filter(([, value]) => value !== undefined),
    )

  async function parsed(): Promise<{ value: V } | { refusal: FlowRefusal }> {
    const result = await validate(options.schema, values)
    if (!isValidationFailure(result)) return { value: { ...result.value, ...accepted() } }
    const found = result.issues.map((issue) => ({ path: issuePath(issue), message: issue.message }))
    return { refusal: refusal(RefusalKind.unavailable, issueSentence(found), found) }
  }

  async function complete(): Promise<FlowMove> {
    const reached = await goTo(applying(values).at(-1)?.id ?? step)
    if (reached !== true) return reached
    for (const candidate of applying(values).slice(0, -1)) {
      // oxlint-disable-next-line no-await-in-loop -- the first step with an issue is the one to show
      const found = await issuesOf(candidate)
      if (found.length === 0) continue
      step = candidate.id
      issues = found
      publish()
      return refusal(RefusalKind.unavailable, issueSentence(found), found)
    }
    const last = applying(values).at(-1)
    const checked = last ? await check(last) : true
    if (checked !== true) return checked
    const output = await parsed()
    if ("refusal" in output) {
      issues = output.refusal.issues
      publish()
      return output.refusal
    }
    status = FlowStatus.completing
    publish()
    try {
      await (options.run ?? options.onComplete)(output.value, { signal: new AbortController().signal, session })
    } catch (error) {
      status = FlowStatus.editing
      publish()
      throw error
    }
    status = FlowStatus.completed
    draft.discard()
    publish()
    return true
  }

  function change(patch: Partial<V>) {
    values = { ...values, ...patch }
    const changed = Object.keys(patch)
    if (issues.length > 0) issues = issues.filter((issue) => !changed.includes(issue.path.split(".")[0] ?? ""))
    keep()
    publish()
  }

  return {
    flow,
    draft,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    change,
    changeFields(fields) {
      // Workaround: a form's fields by name are the flow's fields; `V` is what its schema parses them into.
      change(assumeType<Partial<V>>(fields))
    },
    next,
    back,
    goTo,
    complete,
    async resume() {
      const found = await draft.load()
      if (!found || !isRecord(found.values) || !isString(found.values.step)) return false
      draft.restore()
      values = { ...initial, ...found.values.values }
      if (options.steps.some((candidate) => candidate.id === found.values.step)) step = found.values.step
      resumed = found.savedAt
      draft.setDirty(true)
      publish()
      return true
    },
    restart() {
      checking?.abort()
      checking = undefined
      values = initial
      step = options.steps[0]?.id ?? ""
      status = FlowStatus.editing
      issues = []
      refused = undefined
      resumed = undefined
      draft.discard()
      publish()
    },
    attach(context) {
      const detach = draft.attach(context)
      attached.add(detach)
      return () => {
        if (attached.delete(detach)) detach()
      }
    },
    close() {
      checking?.abort()
      checking = undefined
      for (const detach of attached) detach()
      attached.clear()
    },
    guard: (router, ask) => draft.guard(router, ask),
  }
}
