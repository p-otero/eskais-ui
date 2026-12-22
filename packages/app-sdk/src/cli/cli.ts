#!/usr/bin/env node
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"

import { adopt, adoptUsage } from "./adopt.ts"
import { appCheck, checkUsage } from "./check.ts"
import { appContract, contractUsage } from "./contract.ts"
import { i18nCheck, i18nUsage } from "./i18n.ts"
import { auditUsage, i18nAudit, i18nTranslate, translateUsage } from "./i18n-translate.ts"
import { appMigrate, migrateUsage } from "./migrate.ts"
import { appOpenApi, openApiUsage } from "./openapi.ts"
import { parseResource, routeFiles } from "./routes.ts"

const routesUsage = `app-sdk routes --from <module> --resource <name[:base[:create[:edit]]]>… [--dir src/routes] [--routes-module <module>] [--force]

Writes TanStack Router file routes for each resource: <base>/index.tsx, <base>/<create>.tsx,
<base>/$id/index.tsx and <base>/$id/<edit>.tsx, one line each with resourceRoute. Existing files stay
unless --force.`

type Run = (args: readonly string[], cwd: string, log: (line: string) => void) => number | Promise<number>
type Command = { usage: string; run: Run }

const i18nCommands = new Map<string, Command>([
  ["check", { usage: i18nUsage, run: i18nCheck }],
  ["translate", { usage: translateUsage, run: i18nTranslate }],
  ["audit", { usage: auditUsage, run: i18nAudit }],
])
const commands = new Map<string, Command>([
  ["check", { usage: checkUsage, run: appCheck }],
  ["adopt", { usage: adoptUsage, run: adopt }],
  ["contract", { usage: contractUsage, run: appContract }],
  ["migrate", { usage: migrateUsage, run: appMigrate }],
  ["openapi", { usage: openApiUsage, run: appOpenApi }],
  ["routes", { usage: routesUsage, run: writeRoutes }],
  ["i18n", { usage: usageOf(i18nCommands), run: (args, cwd, log) => dispatch(i18nCommands, args, cwd, log) }],
])

const helpFlags = new Set(["--help", "-h"])

function usageOf(known: ReadonlyMap<string, Command>): string {
  return [...known.values()].map((command) => command.usage).join("\n\n")
}

function dispatch(
  known: ReadonlyMap<string, Command>,
  [name, ...rest]: readonly string[],
  cwd: string,
  log: (line: string) => void,
): number | Promise<number> {
  const command = known.get(name ?? "")
  if (command === undefined) {
    log(usageOf(known))
    return name === undefined || helpFlags.has(name) ? 0 : 2
  }
  if (helpFlags.has(rest.at(-1) ?? "")) {
    const nested = command === commands.get("i18n") ? i18nCommands.get(rest[0] ?? "") : undefined
    log((nested ?? command).usage)
    return 0
  }
  return command.run(rest, cwd, log)
}

/** Runs one command; the ones that import the app or ask a provider answer with a promise. `--help` after any command prints its usage. */
export function main(argv: readonly string[], cwd: string, log: (line: string) => void): number | Promise<number> {
  return dispatch(commands, argv, cwd, log)
}

function writeRoutes(args: readonly string[], cwd: string, log: (line: string) => void): number {
  const { values } = parseArgs({
    args: [...args],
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

if (import.meta.main === true) {
  try {
    process.exitCode = await main(process.argv.slice(2), process.cwd(), (line) => process.stdout.write(`${line}\n`))
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 2
  }
}
