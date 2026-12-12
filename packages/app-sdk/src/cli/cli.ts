#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { appCheck, checkUsage } from "./check.ts"
import { i18nCheck, i18nUsage } from "./i18n.ts"
import { auditUsage, i18nAudit, i18nTranslate, translateUsage } from "./i18n-translate.ts"
import { appOpenApi, openApiUsage } from "./openapi.ts"
import { parseResource, routeFiles } from "./routes.ts"

const routesUsage = `app-sdk routes --from <module> --resource <name[:base[:create[:edit]]]>… [--dir src/routes] [--routes-module <module>] [--force]

Writes TanStack Router file routes for each resource: <base>/index.tsx, <base>/<create>.tsx,
<base>/$id/index.tsx and <base>/$id/<edit>.tsx, one line each with resourceRoute. Existing files stay
unless --force.`

const i18nUsages = [i18nUsage, translateUsage, auditUsage].join("\n\n")
const usage = [checkUsage, openApiUsage, routesUsage, i18nUsages].join("\n\n")

/** Runs one command; the ones that import the app or ask a provider answer with a promise. */
export function main(argv: readonly string[], cwd: string, log: (line: string) => void): number | Promise<number> {
  const [command, ...rest] = argv
  if (command === "check") return appCheck(rest, cwd, log)
  if (command === "openapi") return appOpenApi(rest, cwd, log)
  if (command === "i18n") {
    const [sub, ...options] = rest
    if (sub === "check") return i18nCheck(options, cwd, log)
    if (sub === "translate") return i18nTranslate(options, cwd, log)
    if (sub === "audit") return i18nAudit(options, cwd, log)
    log(i18nUsages)
    return sub === undefined || sub === "--help" ? 0 : 2
  }
  if (command !== "routes") {
    log(usage)
    return command === undefined || command === "--help" ? 0 : 2
  }
  const { values } = parseArgs({
    args: [...rest],
    options: {
      from: { type: "string" },
      resource: { type: "string", multiple: true },
      dir: { type: "string", default: "src/routes" },
      "routes-module": { type: "string" },
      force: { type: "boolean", default: false },
    },
  })
  const resources = values.resource ?? []
  if (values.from === undefined || resources.length === 0) {
    log(routesUsage)
    return 2
  }
  const files = routeFiles({
    from: values.from,
    resources: resources.map(parseResource),
    ...(values["routes-module"] === undefined ? {} : { routesModule: values["routes-module"] }),
  })
  const root = resolve(cwd, values.dir)
  for (const route of files) {
    const target = join(root, route.path)
    if (existsSync(target) && !values.force) {
      log(`kept ${target}`)
      continue
    }
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, route.content)
    log(`wrote ${target}`)
  }
  return 0
}

if (import.meta.main === true)
  process.exitCode = await main(process.argv.slice(2), process.cwd(), (line) => process.stdout.write(`${line}\n`))
