import type { AnyApp } from "../app/define-app.ts"
import { DecisionKind, ResourceAction, ServiceErrorKind } from "../core/constants.ts"
import type { AnyService, CallContext } from "../core/contracts.ts"
import { decisionOf, type Decision } from "../core/decision.ts"
import { ServiceFailure } from "../core/errors.ts"
import { canContextOf, canDecision } from "../permissions/permissions.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { createSession, type Session } from "../session/session.ts"

/** Someone the backend signs in by headers, and who they are to the app, so the contract knows what it decides. */
export type ContractActor = {
  /** What signs them in at the backend: `{ authorization: "Bearer …" }`. */
  readonly headers: Readonly<Record<string, string>>
  /** The app's user, as `GET /me` answers for them: the app decides as `app.as(user)`, with their `permissions`. */
  readonly user?: unknown
  /** Or a session of their own: `createSession({ user, permissions })`. */
  readonly session?: Session | undefined
}

/** What the access cases of one resource share with the others. */
export type AccessContext = {
  readonly app: AnyApp
  readonly resource: AnyResource
  readonly actors: Readonly<Record<string, ContractActor>>
  /** Whether an empty create is refused by the schema, so a create that is let through writes nothing. */
  readonly emptyCreateRefused: () => Promise<boolean>
  readonly add: (name: string, run: (tools: AccessTools) => Promise<void>) => void
}

/** What one case reaches the backend with: its own requests, whose answers are checked apart from the others'. */
export type AccessTools = {
  /** The rows the reader lists, up to the sample. */
  readonly rows: () => Promise<readonly unknown[]>
  readonly serviceAs: (headers: Readonly<Record<string, string>>) => AnyService
}

const context = (): CallContext => ({ signal: new AbortController().signal })

async function answerOf(call: Promise<unknown> | undefined): Promise<ServiceFailure | undefined> {
  return (call ?? Promise.resolve()).then(
    () => undefined,
    (error: unknown) => {
      if (error instanceof ServiceFailure) return error
      throw error
    },
  )
}

function decide(app: AnyApp, actor: ContractActor, verb: ResourceAction, resource: AnyResource, row: unknown) {
  if (actor.session !== undefined) return resource.check(verb, row, { session: actor.session })
  if (!("user" in actor)) return undefined
  return app.as(actor.user).check([verb, resource], row === undefined ? {} : { on: row })
}

function rowReason(resource: AnyResource, verb: ResourceAction, row: unknown, actor: ContractActor) {
  if (row === undefined) return undefined
  const session = actor.session ?? createSession({ user: actor.user ?? null })
  const answer = canDecision(resource.options.can?.({ ...canContextOf(session), verb, row }), {
    notAllowed: "",
    hidden: "",
  })
  return answer.kind === DecisionKind.denied && answer.reason !== "" ? answer.reason : undefined
}

function requestOf(service: AnyService, resource: AnyResource, verb: ResourceAction, row: unknown) {
  if (verb === ResourceAction.list)
    return service.list({ filter: {}, sort: [], size: 1, position: { page: 1 } }, context())
  if (verb === ResourceAction.create) return service.create?.({}, context())
  return service.update?.(resource.idOf(row), {}, context())
}

function kept(
  given: Decision,
  answer: ServiceFailure | undefined,
  what: string,
  sameReason: string | undefined,
): string | undefined {
  const forbidden = answer?.kind === ServiceErrorKind.forbidden
  if (given.kind === DecisionKind.allowed)
    return forbidden ? `${what}: the app allows it, the backend answered 403.` : undefined
  if (!forbidden)
    return `${what}: the app refuses it${given.reason === "" ? "" : ` ("${given.reason}")`}, the backend let it through.`
  const decision = decisionOf(answer)
  const reason = decision?.kind === DecisionKind.denied ? decision.reason : ""
  if (reason === "") return `${what}: the 403 says no sentence.`
  if (sameReason !== undefined && given.reason === sameReason && reason !== sameReason)
    return `${what}: the row says "${sameReason}", the backend's 403 says "${reason}".`
  return undefined
}

/**
 * For each actor and verb, the backend answers as the app decides: a 403 with a sentence where it refuses (a row's own
 * `can` with the same reason), and no 403 where it allows. A create is sent only when the schema refuses an empty one,
 * an update is empty, and a remove is never sent, allowed or refused, so the contract writes nothing.
 */
export function accessCases({ app, resource, actors, emptyCreateRefused, add }: AccessContext) {
  const key = resource.key
  for (const [name, actor] of Object.entries(actors)) {
    if (actor.session === undefined && !("user" in actor)) continue
    const once = async (tools: AccessTools, verb: ResourceAction, row: unknown, label: string) => {
      const given = decide(app, actor, verb, resource, row)
      if (given === undefined || (given.kind !== DecisionKind.allowed && given.kind !== DecisionKind.denied)) return
      if (given.kind === DecisionKind.allowed && verb === ResourceAction.create && !(await emptyCreateRefused())) return
      const answer = await answerOf(requestOf(tools.serviceAs(actor.headers), resource, verb, row))
      const problem = kept(given, answer, `${key}.${verb} ${label}as ${name}`, rowReason(resource, verb, row, actor))
      if (problem !== undefined) throw new Error(problem)
    }
    add(`${key}: as ${name}, the list answers as the app decides`, (tools) =>
      once(tools, ResourceAction.list, undefined, ""),
    )
    if (resource.service.create !== undefined)
      add(`${key}: as ${name}, a create answers as the app decides`, (tools) =>
        once(tools, ResourceAction.create, undefined, ""),
      )
    if (resource.service.update !== undefined)
      add(`${key}: as ${name}, update on each sampled row answers as the app decides`, async (tools) => {
        for (const row of await tools.rows()) {
          // oxlint-disable-next-line no-await-in-loop -- Spec: the rows share the backend, one request at a time
          await once(tools, ResourceAction.update, row, `on ${String(resource.idOf(row))} `)
        }
      })
  }
}
