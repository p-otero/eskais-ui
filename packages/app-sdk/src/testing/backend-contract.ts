import type { AnyApp } from "../app/define-app.ts"
import { Idempotency, ServiceErrorKind } from "../core/constants.ts"
import type { AnyService, CallContext } from "../core/contracts.ts"
import { ServiceFailure } from "../core/errors.ts"
import { isString } from "../core/guards.ts"
import { idempotencyKey } from "../errors/idempotency.ts"
import { openApiDocument } from "../openapi/document.ts"
import type { OpenApiDocument } from "../openapi/types.ts"
import type { AnyResource } from "../resource/resource-types.ts"
import { isValidationFailure, validate } from "../resource/schema.ts"
import { restService } from "../services/rest-service.ts"
import { accessCases, type AccessTools, type ContractActor } from "./contract-access.ts"
import { answerChecker } from "./contract-schema.ts"

export type { ContractActor } from "./contract-access.ts"

/** How the contract reaches the backend: `fetch` against a running server, or a route handler called in process. */
export type ContractFetch = (request: Request) => Promise<Response>

export type BackendContractOptions = {
  fetch: ContractFetch
  /** What a relative path resolves against: `http://localhost` by default. */
  base?: string | undefined
  /**
   * Who the backend signs in, by name: their headers, and the app's `user` (or a `session` from `createSession`) so
   * the contract knows what the app decides for them, per verb and sampled row.
   */
  actors?: Readonly<Record<string, ContractActor>> | undefined
  /** Who reads the records the cases use: the first actor by default, nobody without one. */
  reader?: string | undefined
  /** How many listed rows the access cases try: 5 by default. */
  sample?: number | undefined
  /** A valid create per resource key: a resource whose create takes an idempotency key is created twice with one. */
  creates?: Readonly<Record<string, unknown>> | undefined
  /** The document every answer must keep: the app's own, `openApiDocument(app)`, by default. */
  document?: OpenApiDocument | undefined
}

/** One check the backend's CI runs: a name that says what it holds, and the run, which throws why it doesn't. */
export type ContractCase = {
  readonly name: string
  readonly resource: string
  run(): Promise<void>
}

// Security: a remove is never sent: a backend that lets it through would delete a real row.

async function expectFailure(call: Promise<unknown>, kind: ServiceErrorKind, what: string): Promise<ServiceFailure> {
  const failure = await call.then(
    () => undefined,
    (error: unknown) => error,
  )
  if (failure === undefined) throw new Error(`${what}: the backend accepted it.`)
  if (!(failure instanceof ServiceFailure) || failure.kind !== kind)
    throw new Error(
      `${what}: expected ${kind}, got ${failure instanceof ServiceFailure ? failure.kind : String(failure)}.`,
    )
  return failure
}

type Transport = {
  readonly base: string
  readonly send: ContractFetch
  readonly problems: string[]
}

// Spec: a transport per case, so a problem stays with the case that asked when cases run at once.
function transportsOf(app: AnyApp, options: BackendContractOptions): () => Transport {
  const check = answerChecker(options.document ?? openApiDocument(app))
  return () => {
    const problems: string[] = []
    return {
      base: options.base ?? "http://localhost",
      problems,
      async send(request) {
        const answer = await options.fetch(request)
        const problem = await check(request, answer)
        if (problem !== undefined) problems.push(problem)
        return answer
      },
    }
  }
}

type Tools = AccessTools & { readonly service: AnyService; readonly send: ContractFetch }

function contractService(
  resource: AnyResource,
  transport: Transport,
  headers: Readonly<Record<string, string>>,
): AnyService {
  const wire = resource.service.wire
  if (wire === undefined) throw new TypeError(`${resource.key} has no wire: the contract reaches only a restService.`)
  const send: typeof fetch = (input, init) =>
    transport.send(new Request(new URL(isString(input) ? input : String(input), transport.base), init))
  return restService(wire.base, {
    ...wire.options,
    fetch: send,
    headers: async (context: CallContext) => ({ ...(await wire.options.headers?.(context)), ...headers }),
  })
}

const context = (): CallContext => ({ signal: new AbortController().signal })

const pageOf = (service: AnyService, size: number) =>
  service.list({ filter: {}, sort: [], size, position: { page: 1 } }, context())

async function firstRow(service: AnyService, resource: AnyResource): Promise<unknown> {
  const row: unknown = (await pageOf(service, 1)).items[0]
  if (row === undefined) throw new Error(`${resource.key}: the list is empty, so nothing reads one record.`)
  return row
}

async function readsAsSchema(resource: AnyResource, rows: readonly unknown[]) {
  const schema = resource.options.schema
  if (schema === undefined) return
  for (const row of rows) {
    // oxlint-disable-next-line no-await-in-loop -- Spec: the first row the schema refuses is the one the report names
    const result = await validate(schema, row)
    if (isValidationFailure(result))
      throw new Error(
        `${resource.key}: a row the schema refuses at ${result.issues.map((issue) => JSON.stringify(issue.path ?? [])).join(", ")}: ${result.issues[0]?.message ?? ""}`,
      )
  }
}

function resourceCases(
  app: AnyApp,
  resource: AnyResource,
  options: BackendContractOptions,
  open: () => Transport,
): ContractCase[] {
  const actors = options.actors ?? {}
  const reader = options.reader ?? Object.keys(actors)[0]
  const readerHeaders = reader === undefined ? {} : (actors[reader]?.headers ?? {})
  if (resource.service.wire === undefined) return []
  const key = resource.key
  const sample = options.sample ?? 5
  const reach = (transport: Transport): Tools => {
    const service = contractService(resource, transport, readerHeaders)
    return {
      service,
      send: transport.send,
      serviceAs: (headers) => contractService(resource, transport, headers),
      rows: async () => {
        const { items }: { readonly items: readonly unknown[] } = await pageOf(service, sample)
        return items
      },
    }
  }
  const cases: ContractCase[] = []
  const add = (name: string, run: (tools: Tools) => Promise<void>) =>
    cases.push({
      name,
      resource: key,
      async run() {
        const transport = open()
        const failed = await run(reach(transport)).then(
          () => undefined,
          (error: unknown) => (error instanceof Error ? error : new Error(String(error))),
        )
        const [problem] = transport.problems
        if (problem !== undefined) throw new Error(problem)
        if (failed !== undefined) throw failed
      },
    })
  add(`${key}: the list and one record answer rows the schema reads`, async ({ service }) => {
    const page = await pageOf(service, 20)
    await readsAsSchema(resource, page.items)
    if (page.items.length === 0) return
    await readsAsSchema(resource, [await service.get(resource.idOf(page.items[0]), context())])
  })
  const schema = resource.options.schema
  const emptyCreateRefused = async () => schema !== undefined && isValidationFailure(await validate(schema, {}))
  if (resource.service.create !== undefined && schema !== undefined)
    add(`${key}: a create the schema refuses answers 422 by field`, async ({ service }) => {
      if (!(await emptyCreateRefused())) return
      const failure = await expectFailure(
        service.create?.({}, context()) ?? Promise.resolve(),
        ServiceErrorKind.validation,
        `${key}: an empty create`,
      )
      if ((failure.fields ?? []).length === 0) throw new Error(`${key}: the 422 names no field.`)
    })
  if (resource.versioned && resource.service.update !== undefined)
    add(`${key}: an update with a stale version answers 409 or 412`, async ({ service }) => {
      const row = await firstRow(service, resource)
      await expectFailure(
        service.update?.(resource.idOf(row), {}, { ...context(), version: "stale" }) ?? Promise.resolve(),
        ServiceErrorKind.conflict,
        `${key}: a stale update`,
      )
    })
  add(`${key}: a record read again with its ETag answers 304`, async ({ service, send }) => {
    const row = await firstRow(service, resource)
    const wire = resource.service.wire
    if (wire === undefined || wire.base.includes("{")) return
    const url = new URL(
      `${wire.base.replace(/\/$/u, "")}/${encodeURIComponent(String(resource.idOf(row)))}`,
      options.base ?? "http://localhost",
    )
    const first = await send(new Request(url, { headers: readerHeaders }))
    const tag = first.headers.get("etag")
    if (tag === null) return
    const again = await send(new Request(url, { headers: { ...readerHeaders, "if-none-match": tag } }))
    if (again.status !== 304) throw new Error(`${key}: a read with its ETag answered ${String(again.status)}, not 304.`)
  })
  const created = options.creates?.[key]
  if (created !== undefined && resource.options.idempotency?.create === Idempotency.key)
    add(
      `${key}: a create replayed with its idempotency key answers the same record and writes once`,
      async ({ service }) => {
        const before = (await pageOf(service, 1)).total
        const sent = { ...context(), idempotencyKey: idempotencyKey() }
        const first: unknown = await service.create?.(created, sent)
        const again: unknown = await service.create?.(created, sent)
        if (resource.idOf(first) !== resource.idOf(again))
          throw new Error(
            `${key}: the replay created ${String(resource.idOf(again))} beside ${String(resource.idOf(first))}.`,
          )
        const after = (await pageOf(service, 1)).total
        if (before !== undefined && after !== undefined && after - before !== 1)
          throw new Error(`${key}: one create replayed wrote ${String(after - before)} records.`)
      },
    )
  accessCases({ app, resource, actors, emptyCreateRefused, add })
  return cases
}

/**
 * The cases a backend's CI runs against it: answers as the OpenAPI document says, rows the schema reads, 422, 409 or
 * 412, 304, an idempotent replay, and each actor's verbs and sampled rows as the app decides, with a 403 and a sentence
 * where it refuses. `app-sdk contract --url <base>` runs them; App SDK ships the suite, not a server.
 */
export function backendContract(app: AnyApp, options: BackendContractOptions): readonly ContractCase[] {
  const open = transportsOf(app, options)
  return app.resources.flatMap((resource) => resourceCases(app, resource, options, open))
}

/** Each case's outcome, in order: what `app-sdk contract` prints. */
export async function runContract(
  cases: readonly ContractCase[],
): Promise<readonly { readonly name: string; readonly problem?: string | undefined }[]> {
  const results: { name: string; problem?: string }[] = []
  for (const each of cases) {
    // oxlint-disable-next-line no-await-in-loop -- Spec: a backend's cases share its rows, so they run one at a time
    const problem = await each.run().then(
      () => undefined,
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    )
    results.push(problem === undefined ? { name: each.name } : { name: each.name, problem })
  }
  return results
}
