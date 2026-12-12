import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import { parseArgs } from "node:util"

import { isOneOf, isRecord, isString } from "../core/guards.ts"
import { endpointsOf, openApiDocument } from "../openapi/document.ts"
import { endpointNames, type OpenApiEndpoint } from "../openapi/types.ts"
import { loadApp } from "./check.ts"

export const openApiUsage = `app-sdk openapi [--app <module>] [--export <name>] [--out openapi.json] [--with <endpoint[=path]>]… [--server <url>]… [--title <text>] [--version <x.y.z>]

Writes the contract the app's backend implements, an OpenAPI 3.1 document made from defineApp(…), to --out or to the
output: every resource as its service calls it, the actions, and the endpoints the app's stores use. --with adds one
the app's \`endpoints\` doesn't name (${endpointNames.join(", ")} or all), at its default path or yours:
--with views --with approvals=/v1/approvals. The module is found and loaded as app-sdk check does.`

const every = "all"

type Endpoints = Partial<Record<OpenApiEndpoint, string | true>>

function endpointsIn(given: readonly string[]): { endpoints: Endpoints } | { unknown: string } {
  const endpoints: Endpoints = {}
  for (const entry of given.flatMap((value) => value.split(","))) {
    const [name = "", path] = entry.split("=")
    if (name === every) for (const endpoint of endpointNames) endpoints[endpoint] ??= true
    else if (isOneOf(endpointNames, name)) endpoints[name] = path ?? true
    else return { unknown: name }
  }
  return { endpoints }
}

function projectVersion(cwd: string) {
  try {
    const read: unknown = JSON.parse(readFileSync(resolve(cwd, "package.json"), "utf8"))
    return isRecord(read) && isString(read.version) ? read.version : undefined
  } catch {
    return undefined
  }
}

export async function appOpenApi(args: readonly string[], cwd: string, log: (line: string) => void): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      app: { type: "string" },
      export: { type: "string" },
      out: { type: "string" },
      with: { type: "string", multiple: true, default: [] },
      server: { type: "string", multiple: true },
      title: { type: "string" },
      version: { type: "string" },
      help: { type: "boolean", default: false },
    },
  })
  if (values.help) {
    log(openApiUsage)
    return 0
  }
  const chosen = endpointsIn(values.with)
  if ("unknown" in chosen) {
    log(`"${chosen.unknown}" is no endpoint: ${[...endpointNames, every].join(", ")}`)
    return 2
  }
  const loaded = await loadApp(cwd, values.app, values.export)
  if ("problem" in loaded) {
    log([loaded.problem.message, loaded.problem.suggestion].join("\n→ "))
    return 1
  }
  const { app } = loaded
  const document = openApiDocument(app, {
    info: { title: values.title ?? app.id, version: values.version ?? projectVersion(cwd) },
    endpoints: chosen.endpoints,
    ...(values.server === undefined ? {} : { servers: values.server.map((url) => ({ url })) }),
  })
  const written = JSON.stringify(document, null, 2)
  if (values.out === undefined) {
    log(written)
    return 0
  }
  const target = resolve(cwd, values.out)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, `${written}\n`)
  const paths = Object.keys(document.paths).length
  log(`wrote ${relative(cwd, target).replaceAll("\\", "/")}: ${String(paths)} paths from ${loaded.file}`)
  const served = endpointsOf(app, { endpoints: chosen.endpoints })
  const left = endpointNames.filter((endpoint) => served[endpoint] === undefined)
  if (left.length > 0)
    log(`left out: ${left.join(", ")}; name what the backend serves in defineApp({ endpoints }) or with --with`)
  return 0
}
