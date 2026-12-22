import { TargetKind, ErrorReason, Idempotency, Operation } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { isText } from "../core/guards.ts"
import { appError } from "../errors/adapters.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import { classifyError } from "../errors/plain-error.ts"
import type { AnyResource } from "../resource/resource.ts"
import type { ActionRunOptions, ActionTarget } from "./action.ts"
import type { ActionSpec, BulkWork } from "./action-options.ts"
import type { ActionRequest } from "./action-request.ts"
import { answeredRecords } from "./answered.ts"
import { requestSender } from "./request-sender.ts"
import { isBulkBatchAnswer, mapLimited, type BulkBatchAnswer, type BulkFailure, type BulkResult } from "./bulk.ts"
import { namesRecord } from "../services/path-template.ts"

export type Runner<T, I, R> = (
  target: ActionTarget<T>,
  input: I,
  run: ActionRunOptions,
  signal: AbortSignal,
) => Promise<R>

export function targetRows<T>(target: ActionTarget<T>): readonly T[] {
  if (target.kind === TargetKind.row) return [target.row]
  if (target.kind === TargetKind.rows) return target.rows
  return []
}

export function invoke<Value>(
  call: (context: CallContext) => Promise<Value>,
  run: ActionRunOptions,
  signal: AbortSignal,
  idempotency: Idempotency | undefined,
  key: string | undefined,
): Promise<Value> {
  const { session, router } = run
  if (run.errors)
    return run.errors.run(call, {
      operation: Operation.mutation,
      signal,
      session,
      idempotency,
      idempotencyKey: key,
      router,
    })
  return call({ signal, session, router, ...(key === undefined ? {} : { idempotencyKey: key }) })
}

export const submitKey = (run: ActionRunOptions, idempotency: Idempotency | undefined) =>
  run.idempotencyKey ?? (idempotency === Idempotency.key ? idempotencyKey() : undefined)

export function runOnce<T, I, R>(
  options: Pick<ActionSpec<T, I, R>, "idempotency">,
  work: (target: ActionTarget<T>, input: I, context: CallContext) => Promise<R>,
): Runner<T, I, R> {
  return (target, input, run, signal) =>
    invoke(
      (context) => work(target, input, context),
      run,
      signal,
      options.idempotency,
      submitKey(run, options.idempotency),
    )
}

export function requestResource({ id, resource }: { id: string; resource?: AnyResource | undefined }): AnyResource {
  if (resource) return resource
  throw new TypeError(`"${id}" declares a \`request\` and no \`resource\` to send it through.`)
}

function requestEach<T, I>(options: Bulk<T, I>, request: ActionRequest<T, I, unknown>) {
  const resource = requestResource(options)
  return (row: T, input: I, context: CallContext) =>
    requestSender(options.id)(resource, request, { kind: TargetKind.row, row }, input, context)
}

// Spec: a path that doesn't name the record (`bulk-close`) is the backend's own bulk endpoint: one call with every id.
function requestOnce<T, I>(options: Bulk<T, I>, request: ActionRequest<T, I, unknown>) {
  const resource = requestResource(options)
  return async (rows: readonly T[], input: I, context: CallContext): Promise<BulkBatchAnswer<T> | void> => {
    const answer = await requestSender(options.id)(resource, request, { kind: TargetKind.rows, rows }, input, context)
    return isBulkBatchAnswer<T>(answer) ? answer : undefined
  }
}

const batchFailure = (error: unknown, run: ActionRunOptions): BulkFailure<unknown>["error"] =>
  isText(error)
    ? { ...appError(ErrorReason.conflict, error, { serverMessage: error }), reason: ErrorReason.conflict }
    : classifyError(error, run.errors)

function runBatch<T, I>(
  options: Bulk<T, I>,
  batch: (rows: readonly T[], input: I, context: CallContext) => Promise<BulkBatchAnswer<T> | void>,
): Runner<T, I, BulkResult<T>> {
  const { resource, idempotency } = options
  const idOf = (row: T): unknown => (resource ? resource.idKey(resource.idOf(row)) : row)
  return async (target, input, run, signal) => {
    const key = submitKey(run, idempotency)
    const rows = targetRows(target)
    const answer = await invoke((context) => batch(rows, input, context), run, signal, idempotency, key)
    const failed = (answer?.failed ?? []).map(({ row, error }) => ({ row, error: batchFailure(error, run) }))
    const failedIds = new Set(failed.map(({ row }) => idOf(row)))
    const succeeded = answer?.succeeded ?? rows.filter((row) => !failedIds.has(idOf(row)))
    return { succeeded, failed, ...(key === undefined ? {} : { idempotencyKey: key }) }
  }
}

export function runEach<T, I>(options: Bulk<T, I>): Runner<T, I, BulkResult<T>> {
  if (options.batch) return runBatch(options, options.batch)
  if (options.request !== undefined && !namesRecord(options.request))
    return runBatch(options, requestOnce(options, options.request))
  const each = options.request === undefined ? options.each : requestEach(options, options.request)
  const { resource, idempotency } = options
  const rowKey = (row: T, index: number) => (resource ? resource.idKey(resource.idOf(row)) : String(index))
  return async (target, input, run, signal) => {
    const key = submitKey(run, idempotency)
    const outcomes = await mapLimited(targetRows(target), options.parallel ?? 4, async (row, index) => {
      try {
        const rowKeyed = key === undefined ? undefined : `${key}:${rowKey(row, index)}`
        const result = await invoke((context) => each(row, input, context), run, signal, idempotency, rowKeyed)
        const [now = row] = answeredRecords<T>(result)
        return { row: now }
      } catch (error) {
        if (signal.aborted) throw error
        return { row, error: classifyError(error, run.errors) }
      }
    })
    const failed = outcomes.filter((outcome): outcome is BulkFailure<T> => outcome.error !== undefined)
    const succeeded = outcomes.filter((outcome) => outcome.error === undefined).map((outcome) => outcome.row)
    return { succeeded, failed, ...(key === undefined ? {} : { idempotencyKey: key }) }
  }
}

export type Bulk<T, I> = BulkWork<T, I, string> & { resource?: AnyResource | undefined }
