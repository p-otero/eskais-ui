import { resolve } from "node:path"
import { parseArgs } from "node:util"

import { isFunction, isRecord } from "../core/guards.ts"
import { backendContract, runContract, type ContractActor, type ContractFetch } from "../testing/backend-contract.ts"
import { loadApp } from "./check.ts"
import { loadModule } from "./load-module.ts"

export const contractUsage = `app-sdk contract (--url <base> | --handlers <module>) [--app <module>] [--export <name>] [--actors <module>] [--actor <name>=<header>:<value>]…

Runs the backend contract against the app's backend: every answer as the OpenAPI document says, every resource's rows
read as its schema, a 422 by field, a 409 or 412 on a stale version, a 304 on a read with its ETag, and each actor's
verbs as the app decides, with a 403 and a sentence where it refuses. --actors names a module whose
default export (or \`actors\`) gives each actor's headers and the app's user or session, so every verb and sampled row
answers as the app decides; --actor adds a header by hand. --url sends each request to a running server; --handlers
calls the module's exported fetch handler (\`export default (request) => …\` or \`export const fetch\`) in process.
Exits 1 on any case that fails.`

type Actors = Record<string, ContractActor>

function headersOf(given: readonly string[], actors: Actors): { actors: Actors } | { wrong: string } {
  const signed: Actors = { ...actors }
  for (const entry of given) {
    const at = entry.indexOf("=")
    const colon = entry.indexOf(":", at)
    if (at < 1 || colon < 0) return { wrong: entry }
    const name = entry.slice(0, at)
    const known = signed[name]
    signed[name] = {
      ...known,
      headers: { ...known?.headers, [entry.slice(at + 1, colon).trim()]: entry.slice(colon + 1).trim() },
    }
  }
  return { actors: signed }
}

const isActor = (value: unknown): value is ContractActor => isRecord(value) && isRecord(value.headers)

async function actorsFrom(cwd: string, path: string | undefined): Promise<Actors | undefined> {
  if (path === undefined) return {}
  const loaded = await loadModule(cwd, resolve(cwd, path))
  const given: unknown = isRecord(loaded) ? (loaded.actors ?? loaded.default) : undefined
  if (!isRecord(given) || !Object.values(given).every(isActor)) return undefined
  return Object.fromEntries(Object.entries(given).flatMap(([name, actor]) => (isActor(actor) ? [[name, actor]] : [])))
}

async function handlerFetch(cwd: string, path: string): Promise<ContractFetch | undefined> {
  const loaded = await loadModule(cwd, resolve(cwd, path))
  if (!isRecord(loaded)) return undefined
  const handler: unknown = loaded.fetch ?? loaded.default
  if (!isFunction(handler)) return undefined
  return async (request) => {
    const answer: unknown = await Reflect.apply(handler, undefined, [request])
    if (!(answer instanceof Response)) throw new TypeError(`${path}'s handler answered no Response.`)
    return answer
  }
}

export async function appContract(args: readonly string[], cwd: string, log: (line: string) => void): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      url: { type: "string" },
      handlers: { type: "string" },
      app: { type: "string" },
      export: { type: "string" },
      actors: { type: "string" },
      actor: { type: "string", multiple: true, default: [] },
    },
  })
  if ((values.url === undefined) === (values.handlers === undefined)) {
    log(contractUsage)
    return 2
  }
  const fromModule = await actorsFrom(cwd, values.actors)
  if (fromModule === undefined) {
    log(`${values.actors ?? ""} exports no actors: export default { clerk: { headers, user } }`)
    return 2
  }
  const signedIn = headersOf(values.actor, fromModule)
  if ("wrong" in signedIn) {
    log(`--actor ${signedIn.wrong}: write it as <name>=<header>:<value>`)
    return 2
  }
  const loaded = await loadApp(cwd, values.app, values.export)
  if ("problem" in loaded) {
    log([loaded.problem.message, loaded.problem.suggestion].join("\n→ "))
    return 1
  }
  const fetchFrom =
    values.handlers === undefined ? (request: Request) => fetch(request) : await handlerFetch(cwd, values.handlers)
  if (fetchFrom === undefined) {
    log(
      `${values.handlers ?? ""} exports no fetch handler: export default (request) => Response, or export const fetch`,
    )
    return 1
  }
  const cases = backendContract(loaded.app, {
    fetch: fetchFrom,
    ...(values.url === undefined ? {} : { base: values.url }),
    actors: signedIn.actors,
  })
  const results = await runContract(cases)
  for (const result of results)
    log(
      `${result.problem === undefined ? "ok  " : "FAIL"} ${result.name}${result.problem === undefined ? "" : `\n     ${result.problem}`}`,
    )
  const failed = results.filter((result) => result.problem !== undefined).length
  log(`${String(results.length - failed)} of ${String(results.length)} cases hold.`)
  return failed === 0 ? 0 : 1
}
