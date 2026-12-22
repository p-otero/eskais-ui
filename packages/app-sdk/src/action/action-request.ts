import { TargetKind, ServiceErrorKind } from "../core/constants.ts"
import type { CallContext } from "../core/contracts.ts"
import { UnreadableAnswerError } from "../core/decision.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isFunction, isRecord } from "../core/guards.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { isValidationFailure, issuePath, validate, type StandardSchema } from "../resource/schema.ts"
import { HttpMethod } from "../services/http-method.ts"
import { namesRecord, placeholdersOf } from "../services/path-template.ts"
import type { ActionTarget } from "./action.ts"
import { keepAnswered } from "./answered.ts"

/** What a `request`'s `body` is written from, besides the input. */
export type ActionRequestCall<T> = {
  readonly target: ActionTarget<T>
  /** The row it runs on; `undefined` for a bulk or global action. */
  readonly row: T | undefined
  /** The ids of the target's rows. */
  readonly ids: readonly unknown[]
}

// Workaround: read off a method, so a request over one input or state fits where any is taken, as an action's `run` does.
type BodyWriter<I, Call> = { write(input: I, call: Call): unknown }["write"]

/** One of the backend's own endpoints, under a record or the collection, instead of a `run`. */
export type ActionRequest<T, I, R, Call = ActionRequestCall<T>> = {
  /**
   * After the base of the resource's service, `"{id}/approve"` or `"bulk-assign"`; with a leading `/`, the whole path.
   * `{id}` is the record's; another `{name}` comes from the input, which then leaves it out of the body, or the row.
   */
  path: string
  /** Default `HttpMethod.post`. */
  method?: Exclude<HttpMethod, typeof HttpMethod.get>
  /**
   * Values sent beside the input, `{ verdict: "approved" }`, or a function that writes the whole body. By default the
   * input, with the rows' `ids` when the path has no `{id}`, and no body for an action without input.
   */
  body?: Readonly<Record<string, unknown>> | BodyWriter<I, Call>
  /**
   * What it answers when it isn't the record as it is now: `z.object({ assigned: z.number() })`. Without it, an answer
   * that is the record goes to the cache and the record isn't read again; an empty one has it read.
   */
  returns?: StandardSchema<unknown, R>
}

// oxlint-disable-next-line typescript/no-explicit-any -- the request of an action of any row, input and result
export type AnyActionRequest = ActionRequest<any, any, any>

const perTarget = "<transition>"

/** The `request` of a workflow's `move`, which sends the one of the transition it reaches. */
export const requestPerTarget: AnyActionRequest = { path: perTarget }

export const isRequestPerTarget = (request: AnyActionRequest) => request.path === perTarget

// Spec: a wrapper that maps the rows `get` reads and passes `request` on answers the backend's row, not the app's.
function answersUnmapped({ service }: AnyResource) {
  const own = service.wire?.own
  return own !== undefined && service.request === own.request && service.get !== own.get
}

function keepRecords(resource: AnyResource, answer: unknown, ids: readonly unknown[]) {
  if (answersUnmapped(resource)) return
  const asked = new Set(ids.map((id) => resource.idKey(id)))
  const required = resource.properties().filter((property) => property.required)
  const entries: readonly unknown[] = Array.isArray(answer) ? answer : [answer]
  for (const entry of entries) {
    if (!isRecord(entry) || !required.every((property) => property.key in entry)) continue
    if (asked.has(resource.idKey(resource.idOf(entry)))) keepAnswered(entry)
  }
}

async function returned<R>(schema: StandardSchema<unknown, R>, answer: unknown, path: string): Promise<R> {
  const result = await validate(schema, answer)
  if (!isValidationFailure(result)) return result.value
  const issues = result.issues.map((issue) => `${issuePath(issue)}: ${issue.message}`).join("; ")
  const paths = [...new Set(result.issues.map(issuePath).filter((each) => each !== ""))]
  // Spec: the backend did the work, so this is no failure to send again: the rows are read again instead.
  throw new UnreadableAnswerError(
    `"${path}" ran, and its answer isn't what the action's \`returns\` says: ${issues}`,
    paths,
  )
}

function bodyOf<T, I, R>(request: ActionRequest<T, I, R>, input: I, call: ActionRequestCall<T>): unknown {
  const { body, path } = request
  if (isFunction(body)) return body(input, call)
  if (call.target.kind === TargetKind.query)
    throw new ServiceFailure(
      serviceError(ServiceErrorKind.validation, `"${path}" takes the rows by id: every row that matches has no ids.`),
    )
  const byIds = call.target.kind !== TargetKind.none && !namesRecord(request)
  const beside = { ...(byIds ? { ids: call.ids } : {}), ...body }
  const inPath = new Set(placeholdersOf(path))
  const sent = Object.entries(input ?? {}).filter(([key]) => !inPath.has(key))
  if (input === undefined && body === undefined && !byIds) return undefined
  return { ...beside, ...Object.fromEntries(sent) }
}

export type SendRequest = typeof sendRequest

/** Sends an action's `request` through its resource's service. */
export async function sendRequest<T, I, R>(
  resource: AnyResource,
  request: ActionRequest<T, I, R>,
  target: ActionTarget<T>,
  input: I,
  context: CallContext,
): Promise<unknown> {
  const { service } = resource
  if (!service.request)
    throw new ServiceFailure(
      serviceError(ServiceErrorKind.validation, `The service of "${resource.key}" has no \`request\` to send it with.`),
    )
  const row = target.kind === TargetKind.row ? target.row : undefined
  const rows = row === undefined ? (target.kind === TargetKind.rows ? target.rows : []) : [row]
  const ids = rows.map((entry): unknown => resource.idOf(entry))
  const values = {
    ...(isRecord(row) ? row : {}),
    ...(isRecord(input) ? input : {}),
    ...(row === undefined ? {} : { id: ids[0] }),
  }
  const version = row === undefined ? undefined : resource.versionOf(row)
  const answer = await service.request(
    {
      method: request.method ?? HttpMethod.post,
      path: request.path,
      values,
      body: bodyOf(request, input, { target, row, ids }),
      record: row !== undefined && request.returns === undefined,
    },
    { ...context, ...(version === undefined ? {} : { version }) },
  )
  if (request.returns) return returned(request.returns, answer, request.path)
  keepRecords(resource, answer, ids)
  return answer
}
