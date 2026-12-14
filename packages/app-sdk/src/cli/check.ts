import { existsSync } from "node:fs"
import { relative, resolve } from "node:path"
import { parseArgs } from "node:util"

import { AppProblemCode, checkApp, ProblemSeverity, type AppProblem } from "../app/check-app.ts"
import { isApp, type AnyApp } from "../app/define-app.ts"
import { isRecord } from "../core/guards.ts"
import type { Problem } from "./i18n-check.ts"
import { checkProject } from "./i18n.ts"
import { loadModule } from "./load-module.ts"
import { rawFetches } from "./source-scan.ts"
import { counted } from "./words.ts"

export const checkUsage = `app-sdk check [--app <module>] [--export <name>] [--src <dir>]… [--messages <dir>]… [--default <code>] [--strict] [--json]

Checks an app built on App SDK, offline: it loads, with its path aliases and JSX, the module that exports defineApp(…) (--app; by default the first
of app.ts, src/app.ts, lib/app.ts, src/lib/app.ts, admin/app.ts, src/admin/app.ts; its \`app\` export, its default one or the first app it exports) and
reports resources nothing permits, action labels some language lacks, refusals without a reason, nav items for missing
resources, destructive actions without a confirmation, field labels some language lacks, tenant resources whose
service sends no tenant, actions whose request has nothing to send it or to fill its path; then every problem of i18n check, and fetch("/api…") by hand in the sources (--src, the
project by default). Exits 1 on an error, or on a warning with --strict.`

const candidates = ["", "src/", "lib/", "src/lib/", "admin/", "src/admin/"].map((folder) => `${folder}app.ts`)

export type CheckProblem = AppProblem | Problem

export type CheckReport = {
  ok: boolean
  errors: number
  warnings: number
  /** The app module, relative to the project; `undefined` when none was loaded. */
  app: string | undefined
  problems: CheckProblem[]
}

type Loaded = { app: AnyApp; file: string } | { problem: AppProblem }

const failure = (message: string, suggestion: string, file?: string): Loaded => ({
  problem: {
    severity: ProblemSeverity.error,
    code: AppProblemCode.appModule,
    message,
    suggestion,
    ...(file === undefined ? {} : { file }),
  },
})

function appOf(module: unknown, name: string | undefined): AnyApp | undefined {
  if (!isRecord(module)) return undefined
  if (name !== undefined) {
    const named = module[name]
    return isApp(named) ? named : undefined
  }
  const preferred = [module.app, module.default]
  return [...preferred, ...Object.values(module)].find(isApp)
}

/** Bundles and imports the app's module: its `app` export, its default one or the first app it exports, or the one named. */
export async function loadApp(cwd: string, given: string | undefined, name: string | undefined): Promise<Loaded> {
  const path = given === undefined ? candidates.map((file) => resolve(cwd, file)).find(existsSync) : resolve(cwd, given)
  if (path === undefined)
    return failure(
      `no app module: none of ${candidates.join(", ")} exists`,
      "export const app = defineApp({ resources, nav, permissions, i18n }) from one of them, or pass --app <module>",
    )
  const file = relative(cwd, path).replaceAll("\\", "/")
  let module: unknown
  try {
    module = await loadModule(cwd, path)
  } catch (error) {
    return failure(
      `${file} can't be imported: ${error instanceof Error ? error.message : String(error)}`,
      "it runs in Node, without a browser or a server: keep what needs one inside functions, or call checkApp(app) in a test",
      file,
    )
  }
  const app = appOf(module, name)
  if (app === undefined)
    return failure(
      `${file} exports no app${name === undefined ? "" : ` named ${name}`}`,
      "export const app = defineApp({ … })",
      file,
    )
  return { app, file }
}

export type CheckArgs = {
  app?: string
  export?: string
  src?: readonly string[]
  messages?: readonly string[]
  reference?: string
  strict?: boolean
}

/** The app's definitions, its catalogs and its sources: every problem, in that order. */
export async function checkAppProject(args: CheckArgs, cwd: string): Promise<CheckReport> {
  const loaded = await loadApp(cwd, args.app, args.export)
  const problems: CheckProblem[] = "problem" in loaded ? [loaded.problem] : checkApp(loaded.app)
  const catalogs = checkProject(
    {
      ...(args.messages === undefined ? {} : { messages: args.messages }),
      ...(args.src === undefined ? {} : { src: args.src }),
      ...(args.reference === undefined ? {} : { reference: args.reference }),
    },
    cwd,
  )
  problems.push(...(catalogs?.problems ?? []), ...rawFetches(args.src ?? ["."], cwd))
  const errors = problems.filter((problem) => problem.severity === ProblemSeverity.error).length
  const warnings = problems.length - errors
  return {
    ok: errors === 0 && (args.strict !== true || warnings === 0),
    errors,
    warnings,
    app: "file" in loaded ? loaded.file : undefined,
    problems,
  }
}

function where(problem: CheckProblem) {
  const parts: string[] = []
  if ("resource" in problem && problem.resource !== undefined) parts.push(`resource ${problem.resource}`)
  if ("action" in problem && problem.action !== undefined) parts.push(`action ${problem.action}`)
  if ("item" in problem && problem.item !== undefined) parts.push(`nav item ${problem.item}`)
  if (problem.file !== undefined)
    parts.push(problem.line === undefined ? problem.file : `${problem.file}:${String(problem.line)}`)
  return parts.join(", ")
}

function line(problem: CheckProblem) {
  const at = where(problem)
  return [
    `  ${problem.severity.padEnd(7)} ${problem.code.padEnd(28)} ${problem.message}`,
    ...(at === "" ? [] : [`    at ${at}`]),
    ...(problem.suggestion === undefined ? [] : [`    → ${problem.suggestion}`]),
  ].join("\n")
}

export async function appCheck(args: readonly string[], cwd: string, log: (line: string) => void): Promise<number> {
  const { values } = parseArgs({
    args: [...args],
    options: {
      app: { type: "string" },
      export: { type: "string" },
      src: { type: "string", multiple: true },
      messages: { type: "string", multiple: true },
      default: { type: "string" },
      strict: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
    },
  })
  const report = await checkAppProject(
    {
      strict: values.strict,
      ...(values.app === undefined ? {} : { app: values.app }),
      ...(values.export === undefined ? {} : { export: values.export }),
      ...(values.src === undefined ? {} : { src: values.src }),
      ...(values.messages === undefined ? {} : { messages: values.messages }),
      ...(values.default === undefined ? {} : { reference: values.default }),
    },
    cwd,
  )
  if (values.json) log(JSON.stringify(report, null, 2))
  else {
    if (report.app !== undefined) log(report.app)
    for (const problem of report.problems) log(line(problem))
    log(`${counted(report.errors, "error", "errors")}, ${counted(report.warnings, "warning", "warnings")}`)
  }
  return report.ok ? 0 : 1
}
