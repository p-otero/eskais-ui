import { existsSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"

import { buildMockup, isScheme, Scheme, summary, type BuildOutcome } from "./build"
import { classesText, unknownClasses } from "./classes"
import { DEFAULT_MAX_PROBLEMS, formatProblems, isWarning, Severity, type Problem } from "./checks"
import { setEngine, type Engine } from "./engine"
import { galleryHeadline, galleryJson, galleryLines, screenshotSummary, writeGallery } from "./gallery"
import { componentDetail, detailJson, detailText, indexJson, indexText } from "./inspect"
import { displayPath, EnvironmentError, findProject, mockupDirectory, type MockupProject } from "./project"
import { registryListJson, registryListText } from "./registry"
import { sdkDetail, sdkDetailJson, sdkDetailText, sdkIndexJson, sdkIndexText } from "./sdk"
import { readStates, selectStates } from "./states"
import { failures, outFor, partsSummary, validateMockup, type ValidateOutcome } from "./validate"
import { version } from "./version"

const Command = {
  inspect: "inspect",
  build: "build",
  validate: "validate",
  gallery: "gallery",
  clean: "clean",
  classes: "classes",
} as const
type Command = (typeof Command)[keyof typeof Command]

const COMMANDS: readonly Command[] = Object.values(Command)
const BUILDS: readonly Command[] = [Command.build, Command.validate]
const VALUE_FLAGS = new Set([
  "--project",
  "--css",
  "--tsconfig",
  "--tailwind",
  "--theme",
  "--scheme",
  "--out",
  "--max",
  "--state",
  "--allow",
])
const SWITCHES = new Set(["--json", "--gallery", "--no-agent", "--strict", "--debug"])

const FLAG_COMMANDS: Readonly<Record<string, readonly Command[]>> = {
  "--project": COMMANDS,
  "--css": COMMANDS,
  "--tsconfig": COMMANDS,
  "--tailwind": COMMANDS,
  "--debug": COMMANDS,
  "--theme": BUILDS,
  "--scheme": BUILDS,
  "--out": BUILDS,
  "--max": BUILDS,
  "--state": BUILDS,
  "--gallery": BUILDS,
  "--no-agent": [Command.validate],
  "--strict": BUILDS,
  "--allow": [Command.classes],
  "--json": [Command.inspect, Command.validate, Command.gallery, Command.classes],
  "--registry": [Command.inspect],
  "--sdk": [Command.inspect],
}

// Spec: these already stop a command that doesn't read them with exit 2, in run().
const REFUSED_ELSEWHERE = new Set(["--gallery", "--no-agent", "--state"])
const ONE_NAME: readonly Command[] = BUILDS
const DEBUG_FLAG = "--debug"

const usage = (command: string) => `eskais-mockup ${version}: offline HTML mockups of a project's own components

  ${command} inspect [Names…] [--registry [@namespace…] | --sdk] [--json]
  ${command} build <name> [--state <name>|all] [--theme <name>] [--scheme light|dark|system] [--out <file>] [--gallery] [--strict]
  ${command} validate <name> [--state <name>|all] [--gallery] [--no-agent] [--strict] [--json]
  ${command} gallery [dir] [--json]
  ${command} clean [name]
  ${command} classes [paths…] [--allow <class,…>] [--json]
  ${command} --version

Every command takes --project <dir>, --css <file> (the stylesheet), --tsconfig <file> and --tailwind <dir>
(a folder whose packages resolve Tailwind, in a workspace where only an app installs it), and --debug, which
prints the stack of an unexpected error (or set DEBUG=eskais-mockup). A flag the command doesn't read, a value
given to a switch or a second mockup name is a warning on stderr, and exit 2 with --strict.
validate reports some rules as warnings on stderr (a fetch it can't follow, a palette colour, a possibly
destructive control…): --strict makes every warning a problem with exit 1. A future minor release makes --strict
the default; run with it.
inspect lists the project's components; --registry lists the registry items it has not installed
(components.json's registries, or shadcn/ui's without any; @shadcn or a namespace picks them),
--sdk the @ui-sdk subpaths it installs, and --sdk <name> one primitive's parts and props.
classes compiles every class in the sources (class attributes, cn()/cva() arguments, variables named for
classes) with the project's Tailwind and stylesheet, and lists each one that generates no CSS with its file:line.
validate also opens each page in a headless Chrome, Chromium or Edge (ESKAIS_MOCKUP_BROWSER names one) with UI
SDK's agent bridge, and reports controls agents can't see or find by name and destructive ones without
data-agent-confirm; --no-agent skips it. validate --json prints the outcome as JSON, each problem with its severity.
A mockup lives in <project>/.mockups/<name>/ with screen.tsx, fixtures.ts, parts/ and an optional
../wrapper.tsx. fixtures.ts may export states = { empty: {…}, error: {…} }, the screen's props in each named
state: --state <name> builds out-<name>-<theme>.html, --state all one page per state. Build each state and theme as out-<state>-<theme>.html, capture each as a PNG with the
same name, and gallery writes <dir>/gallery.html (default .mockups) with every screenshot. Exit codes: 0 ok, 1 problems to fix, 2 environment or usage error.`

type Options = {
  command: Command
  names: string[]
  warnings: string[]
  allow: string[]
  json: boolean
  gallery: boolean
  agent: boolean
  strict: boolean
  registry: boolean
  sdk: boolean
  max: number
  scheme: Scheme
  project?: string | undefined
  css?: string | undefined
  tsconfig?: string | undefined
  tailwind?: string | undefined
  theme?: string | undefined
  out?: string | undefined
  state?: string | undefined
}

function isCommand(value: string): value is Command {
  return COMMANDS.some((command) => command === value)
}

function listed(values: readonly string[]): string {
  return values.length < 2 ? (values[0] ?? "") : `${values.slice(0, -1).join(", ")} and ${values.at(-1) ?? ""}`
}

function editDistance(left: string, right: string): number {
  let row = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= right.length; j += 1) {
      next.push(
        Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (left[i - 1] === right[j - 1] ? 0 : 1)),
      )
    }
    row = next
  }
  return row[right.length] ?? 0
}

function unknownFlag(flag: string, command: Command): EnvironmentError {
  const known = Object.keys(FLAG_COMMANDS)
  const [close] = known
    .map((name) => ({ name, distance: editDistance(name, flag) }))
    .filter(({ distance }) => distance <= 2)
    .toSorted((left, right) => left.distance - right.distance)
    .map(({ name }) => name)
  const takes = known.filter((name) => FLAG_COMMANDS[name]?.includes(command))
  const hint = close === undefined ? "" : ` (did you mean ${close}?)`
  return new EnvironmentError(`unknown option "${flag}"${hint}; ${command} takes ${listed(takes)}`)
}

function ignoredFlag(flag: string, command: Command): string | null {
  const commands = FLAG_COMMANDS[flag]
  if (commands === undefined || commands.includes(command) || REFUSED_ELSEWHERE.has(flag)) return null
  return `${command} ignores ${flag}; it works with ${listed(commands)}`
}

function parseArgs(argv: string[]): Options | "help" | "version" {
  const [command, ...rest] = argv
  if (command === undefined || command === "help" || command === "--help" || command === "-h") return "help"
  if (command === "version" || command === "--version" || command === "-v") return "version"
  if (!isCommand(command)) {
    throw new EnvironmentError(`unknown command "${command}"; use inspect, build, validate, gallery, clean or classes`)
  }
  const options: Options = {
    command,
    names: [],
    warnings: [],
    allow: [],
    json: false,
    gallery: false,
    agent: true,
    strict: false,
    registry: false,
    sdk: false,
    max: DEFAULT_MAX_PROBLEMS,
    scheme: Scheme.system,
  }
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index] ?? ""
    const separator = argument.indexOf("=")
    const flag = separator === -1 ? argument : argument.slice(0, separator)
    const inline = separator === -1 ? undefined : argument.slice(separator + 1)
    if (flag.startsWith("--")) {
      const ignored = ignoredFlag(flag, command)
      if (ignored !== null) options.warnings.push(ignored)
    }
    if (SWITCHES.has(flag) && inline !== undefined) {
      options.warnings.push(`${flag} takes no value; "${argument}" is read as ${flag}`)
    }
    if (flag === DEBUG_FLAG) continue
    if (flag === "--json") {
      options.json = true
      continue
    }
    if (flag === "--gallery") {
      options.gallery = true
      continue
    }
    if (flag === "--no-agent") {
      options.agent = false
      continue
    }
    if (flag === "--strict") {
      options.strict = true
      continue
    }
    if (flag === "--registry" || flag === "--sdk") {
      options[flag === "--registry" ? "registry" : "sdk"] = true
      if (inline !== undefined) options.names.push(inline)
      continue
    }
    if (flag === "--help" || flag === "-h") return "help"
    if (flag === "--version") return "version"
    if (VALUE_FLAGS.has(flag)) {
      const value = inline ?? rest[index + 1]
      if (value === undefined) throw new EnvironmentError(`${flag} needs a value`)
      if (inline === undefined && value.startsWith("--")) {
        options.warnings.push(
          `${flag} took "${value}" as its value; give ${flag} its value before ${value}, or write ${flag}=${value}`,
        )
      }
      if (inline === undefined) index += 1
      applyValue(options, flag, value)
      continue
    }
    if (flag.startsWith("-")) throw unknownFlag(flag, command)
    options.names.push(argument)
  }
  const extra = ONE_NAME.includes(command) ? options.names.slice(1) : []
  if (extra.length > 0) {
    options.warnings.push(`${command} takes one mockup name; it ignores ${listed(extra.map((name) => `"${name}"`))}`)
  }
  return options
}

function applyValue(options: Options, flag: string, value: string) {
  if (flag === "--max") {
    const max = Number(value)
    if (!Number.isInteger(max) || max < 1) throw new EnvironmentError(`--max needs a positive whole number`)
    options.max = max
    return
  }
  if (flag === "--scheme") {
    if (!isScheme(value)) {
      throw new EnvironmentError(`--scheme must be light, dark or system`)
    }
    options.scheme = value
    return
  }
  if (flag === "--state" && !/^[\w-]+$/.test(value)) throw new EnvironmentError(`"${value}" is not a state name`)
  if (flag === "--allow") options.allow.push(...value.split(",").filter(Boolean))
  if (flag === "--project") options.project = value
  if (flag === "--css") options.css = value
  if (flag === "--tsconfig") options.tsconfig = value
  if (flag === "--tailwind") options.tailwind = value
  if (flag === "--state") options.state = value
  if (flag === "--theme") options.theme = value
  if (flag === "--out") options.out = value
}

function mockupName(options: Options): string {
  const name = options.names[0]
  if (name === undefined) throw new EnvironmentError(`${options.command} needs a mockup name`)
  return name
}

function runGallery(options: Options, cwd: string): number {
  if (options.names.length > 1) throw new EnvironmentError("gallery takes one folder")
  const named = options.names[0]
  const dir =
    named === undefined ? join(findProject(projectOptions(options, cwd)).root, ".mockups") : resolve(cwd, named)
  const outcome = writeGallery(dir)
  if (options.json) console.log(JSON.stringify(galleryJson(outcome, cwd), null, 2))
  else for (const line of galleryLines(outcome, cwd)) console.log(line)
  return outcome.path === null ? 1 : 0
}

function printGallery(project: MockupProject, cwd: string) {
  const outcome = writeGallery(join(project.root, ".mockups"))
  console.log(galleryHeadline(outcome, cwd))
}

function projectOptions(options: Options, cwd: string) {
  return { cwd, project: options.project, css: options.css, tsconfig: options.tsconfig, tailwind: options.tailwind }
}

async function statesLine(project: MockupProject, mockup: string): Promise<string[]> {
  try {
    const states = await readStates(project, mockup)
    return states === null || states.length === 0 ? [] : [`states ${states.length}: ${states.join(", ")}`]
  } catch {
    return []
  }
}

async function run(options: Options, cwd: string): Promise<number> {
  if (options.gallery && options.command !== "build" && options.command !== "validate") {
    throw new EnvironmentError("--gallery works with build and validate; use the gallery command")
  }
  if (!options.agent && options.command !== "validate") throw new EnvironmentError("--no-agent works with validate")
  if (options.state !== undefined && options.command !== "build" && options.command !== "validate") {
    throw new EnvironmentError("--state works with build and validate")
  }
  if (options.command === "gallery") return runGallery(options, cwd)
  const project = findProject(projectOptions(options, cwd))
  if (options.command === "classes") {
    const outcome = await unknownClasses(project, options.names, cwd, options.allow)
    console.log(options.json ? JSON.stringify(outcome, null, 2) : classesText(outcome))
    return outcome.unknown.length === 0 ? 0 : 1
  }
  if (options.command === "inspect") {
    if (options.registry && options.sdk) {
      throw new EnvironmentError("inspect takes --registry or --sdk, not both")
    }
    if (options.registry) {
      console.log(
        options.json
          ? JSON.stringify(await registryListJson(project, cwd, options.names), null, 2)
          : await registryListText(project, cwd, options.names),
      )
      return 0
    }
    if (options.sdk) {
      if (options.names.length === 0) {
        console.log(options.json ? JSON.stringify(sdkIndexJson(project), null, 2) : sdkIndexText(project, cwd))
        return 0
      }
      const details = options.names.map((name) => sdkDetail(project, name))
      console.log(
        options.json
          ? JSON.stringify(
              details.map((detail) => sdkDetailJson(detail, cwd)),
              null,
              2,
            )
          : details.map((detail) => sdkDetailText(detail, cwd)).join("\n\n"),
      )
      return 0
    }
    if (options.names.length === 0) {
      console.log(options.json ? JSON.stringify(indexJson(project, cwd), null, 2) : indexText(project, cwd))
      return 0
    }
    const details = options.names.map((name) => componentDetail(project, name))
    console.log(
      options.json
        ? JSON.stringify(
            details.map((detail) => detailJson(detail, cwd)),
            null,
            2,
          )
        : details.map((detail) => detailText(detail, cwd)).join("\n\n"),
    )
    return 0
  }
  if (options.command === "clean") {
    if (options.names.length > 1) throw new EnvironmentError("clean takes one mockup name")
    const named = options.names[0]
    const target = named === undefined ? join(project.root, ".mockups") : mockupDirectory(project, named)
    const shown = displayPath(target, cwd)
    if (!existsSync(target)) {
      console.log(`nothing to clean: ${shown} does not exist`)
      return 0
    }
    rmSync(target, { recursive: true, force: true })
    console.log(`removed ${shown}`)
    return 0
  }
  const settings = {
    name: mockupName(options),
    scheme: options.scheme,
    cwd,
    theme: options.theme,
    out: options.out,
  }
  const mockup = mockupDirectory(project, settings.name)
  if (!existsSync(join(mockup, "screen.tsx"))) {
    throw new EnvironmentError(
      `no mockup named ${settings.name}: ${displayPath(join(mockup, "screen.tsx"), cwd)} does not exist`,
    )
  }
  const states = await selectStates(project, mockup, options.state)
  if (options.command === "build") {
    const outcomes: BuildOutcome[] = []
    for (const state of states) {
      // oxlint-disable-next-line no-await-in-loop -- each build writes the same entry file and registry cache
      outcomes.push(await buildMockup(project, { ...settings, state, out: outFor(options.out, state, states) }))
    }
    const warnings = outcomes.flatMap((outcome) => outcome.warnings)
    const screen = displayPath(join(mockup, "screen.tsx"), cwd)
    const problems = failures(
      { problems: outcomes.flatMap((outcome) => outcome.problems), warnings },
      screen,
      options.strict,
    )
    if (!options.strict) for (const warning of warnings) console.error(`warning: ${warning}`)
    if (problems.length > 0) {
      for (const line of formatProblems(problems, options.max)) console.log(line)
      return 1
    }
    for (const outcome of outcomes) console.log(summary(outcome, cwd))
    if (options.gallery) printGallery(project, cwd)
    return 0
  }
  const outcome = await validateMockup(project, settings, states, options.agent)
  const screen = displayPath(join(mockup, "screen.tsx"), cwd)
  const problems = failures(outcome, screen, options.strict)
  if (options.json) {
    const report = validateJson(outcome, problems, options.strict, cwd)
    const gallery = options.gallery && problems.length === 0 ? writeGallery(join(project.root, ".mockups")) : null
    console.log(JSON.stringify(gallery === null ? report : { ...report, gallery: galleryJson(gallery, cwd) }, null, 2))
    return problems.length === 0 ? 0 : 1
  }
  if (!options.strict) {
    const located = outcome.problems.filter((problem) => isWarning(problem))
    for (const line of formatProblems(located, options.max)) console.error(`warning: ${line}`)
    for (const warning of outcome.warnings) console.error(`warning: ${warning}`)
  }
  const summaryLines = [
    ...partsSummary(outcome.build.manifest),
    ...(await statesLine(project, mockup)),
    ...(outcome.agent === undefined ? [] : [outcome.agent]),
    screenshotSummary(mockup),
  ]
  if (problems.length > 0) {
    for (const line of formatProblems(problems, options.max)) console.log(line)
    for (const line of summaryLines) console.log(line)
    return 1
  }
  for (const built of outcome.builds) console.log(`ok ${summary(built, cwd)}`)
  for (const line of summaryLines) console.log(line)
  if (options.gallery) printGallery(project, cwd)
  return 0
}

function validateJson(outcome: ValidateOutcome, problems: Problem[], strict: boolean, cwd: string) {
  const warned = strict ? [] : outcome.problems.filter((problem) => isWarning(problem))
  return {
    ok: problems.length === 0,
    strict,
    problems: [...problems, ...warned]
      .map((problem) => ({ ...problem, severity: problem.severity ?? Severity.error }))
      .toSorted(
        (left, right) => left.file.localeCompare(right.file) || left.line - right.line || left.column - right.column,
      ),
    warnings: strict ? [] : outcome.warnings,
    pages: outcome.builds.map((built) => ({ path: displayPath(built.outPath, cwd), size: built.total })),
    manifest: {
      install: outcome.build.manifest.install,
      proposed: outcome.build.manifest.proposed,
      sdkParts: outcome.build.manifest.sdkParts,
      gaps: outcome.build.manifest.gaps,
    },
    agent: outcome.agent ?? null,
  }
}

function debugging(argv: string[]): boolean {
  const debug = process.env["DEBUG"] ?? ""
  return argv.includes(DEBUG_FLAG) || debug.split(/[\s,]+/).some((name) => name === "eskais-mockup" || name === "*")
}

// Spec: an error the CLI doesn't expect is one line, the exit code a thrown error always gave (1); the stack only
// with --debug or DEBUG=eskais-mockup.
function reportUnexpected(error: unknown, debug: boolean) {
  const message = error instanceof Error ? error.message.split("\n")[0] : String(error)
  console.error(`eskais-mockup: unexpected error: ${message}`)
  if (debug && error instanceof Error && error.stack !== undefined) console.error(error.stack)
  else console.error("run again with --debug (or DEBUG=eskais-mockup) for the stack")
  process.exitCode = 1
}

export async function main(runtime: Engine, argv: string[]) {
  const debug = debugging(argv)
  try {
    setEngine(runtime)
    process.on("unhandledRejection", (reason) => {
      const message = reason instanceof Error ? reason.message : String(reason)
      console.error(`warning: the mockup left a promise rejected (${message})`)
    })
    const options = parseArgs(argv)
    if (options === "help") console.log(usage(runtime.command))
    else if (options === "version") console.log(`eskais-mockup ${version}`)
    else {
      if (options.strict && BUILDS.includes(options.command) && options.warnings.length > 0) {
        throw new EnvironmentError(options.warnings.map((warning) => `${warning} (--strict)`).join("\n"))
      }
      for (const warning of options.warnings) console.error(`warning: ${warning}`)
      process.exitCode = await run(options, process.cwd())
    }
  } catch (error) {
    if (error instanceof EnvironmentError) {
      console.error(error.message)
      process.exitCode = 2
    } else reportUnexpected(error, debug)
  }
}
