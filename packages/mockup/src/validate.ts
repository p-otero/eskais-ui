import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"

import { auditPages, findBrowser, FindingKind, findingMessage } from "./agent-check"
import { buildMockup, mockupSourceFiles, type BuildOutcome, type BuildSettings, type MockupManifest } from "./build"
import {
  importRule,
  isWarning,
  partStyleProblems,
  sdkImportProblems,
  Severity,
  sourceProblems,
  type Problem,
} from "./checks"
import { engine } from "./engine"
import {
  baseUrlSource,
  checkTsconfig,
  displayPath,
  EnvironmentError,
  installedMajor,
  mockupDirectory,
  projectSourceFiles,
  sourceBasenames,
  type MockupProject,
} from "./project"
import { sdkDuplicateWarnings } from "./parts"
import { mockupTsconfigPath } from "./registry"
import { sdkPublicSpecifiers } from "./sdk"
import { plural } from "./words"

export type ValidateOutcome = {
  build: BuildOutcome
  builds: BuildOutcome[]
  /** Errors, and warnings with `severity: "warning"`: see `failures`. */
  problems: Problem[]
  /** What the run couldn't check or found odd, without a place in a file. */
  warnings: string[]
  /** What the agent check read, when it ran: "agent 3 components, 4 controls (2 pages)". */
  agent?: string
}

type AgentCheck = { problems: Problem[]; warnings: string[]; summary?: string }

const TYPE_ERROR = /^(.+)\((\d+),(\d+)\): error (TS\d+): (.*)$/
const BROWSER_GLOBAL =
  /\b(window|document|navigator|localStorage|sessionStorage|matchMedia|ResizeObserver|IntersectionObserver|MutationObserver)\b/

export function parseTypeErrors(output: string, project: MockupProject, cwd: string): Problem[] {
  const problems: Problem[] = []
  for (const line of output.split(/\r?\n/)) {
    const match = TYPE_ERROR.exec(line)
    if (match !== null) {
      problems.push({
        file: displayPath(resolve(project.root, match[1] ?? ""), cwd),
        line: Number(match[2]),
        column: Number(match[3]),
        rule: "type",
        message: `${match[4] ?? "error"}: ${match[5] ?? ""}`.trimEnd(),
      })
      continue
    }
    const previous = problems.at(-1)
    if (previous !== undefined && /^\s{2}\S/.test(line)) previous.message = `${previous.message} ${line.trim()}`
  }
  return problems
}

function sourceFiles(mockup: string): string[] {
  return mockupSourceFiles(mockup)
}

async function typecheck(project: MockupProject, mockup: string): Promise<Problem[]> {
  const config = existsSync(mockupTsconfigPath(mockup)) ? mockupTsconfigPath(mockup) : checkTsconfig(project.tsconfig)
  const typescript = installedMajor(project, "typescript")
  const withBaseUrl = typescript !== null && typescript >= 7 ? baseUrlSource(config) : null
  if (withBaseUrl !== null) {
    throw new EnvironmentError(
      `${displayPath(withBaseUrl, process.cwd())} sets "baseUrl", which TypeScript ${typescript} removed (TS5102): delete it and keep "paths", whose targets resolve from that tsconfig's folder ("@/*": ["./src/*"]).`,
    )
  }
  const files = sourceFiles(mockup).map((file) => displayPath(file, project.root))
  const result = await engine().typecheck(project, mockup, config, files)
  if (result.ok) return []
  const problems = parseTypeErrors(result.output, project, process.cwd())
  if (problems.length === 0) {
    throw new EnvironmentError(
      `${result.checker} could not read ${displayPath(config, process.cwd())}:\n${result.output.trim()}`,
    )
  }
  return problems
}

export function renderRunner(mockup: string, state?: string): string {
  const wrapper = existsSync(join(dirname(mockup), "wrapper.tsx"))
  return [
    'import { createElement } from "react"',
    'import { renderToString } from "react-dom/server"',
    'import Screen from "./screen"',
    ...(state === undefined ? [] : ['import { states } from "./fixtures"']),
    ...(wrapper ? ['import Wrapper from "../wrapper"'] : []),
    "try {",
    `  const screen = createElement(Screen, ${state === undefined ? "{}" : `states[${JSON.stringify(state)}]`})`,
    `  const html = renderToString(${wrapper ? "createElement(Wrapper, null, screen)" : "screen"})`,
    '  console.log(html.trim() === "" ? "MOCKUP_RENDER empty" : "MOCKUP_RENDER ok")',
    "} catch (error) {",
    '  console.error("MOCKUP_RENDER error:", error instanceof Error ? error.message : String(error))',
    "  process.exitCode = 1",
    "}",
    "",
  ].join("\n")
}

function firstLine(output: string): string {
  return output.split(/\r?\n/).find((line) => line.trim() !== "") ?? "the server render failed"
}

async function smokeRender(
  project: MockupProject,
  mockup: string,
  cwd: string,
  state: string | undefined,
): Promise<{ problems: Problem[]; warnings: string[] }> {
  const screen = join(mockup, "screen.tsx")
  const inState = state === undefined ? "" : ` in the ${state} state`
  const located = (rule: string, message: string): Problem[] => [
    { file: displayPath(screen, cwd), line: 1, column: 1, rule, message: `${message}${inState}` },
  ]
  const runner = join(mockup, ".render-check.tsx")
  writeFileSync(runner, renderRunner(mockup, state))
  let output: string
  try {
    output = await engine().run(project, runner, { NODE_ENV: "production" })
  } finally {
    rmSync(runner, { force: true })
  }
  if (output.includes("MOCKUP_RENDER ok")) return { problems: [], warnings: [] }
  if (output.includes("MOCKUP_RENDER empty")) {
    const props = state === undefined ? "without props" : `in the ${state} state`
    return { problems: [], warnings: [`${displayPath(screen, cwd)} renders no markup ${props}`] }
  }
  const reported = output
    .split(/\r?\n/)
    .find((line) => line.startsWith("MOCKUP_RENDER error:"))
    ?.replace("MOCKUP_RENDER error:", "")
    .trim()
  const message =
    reported === undefined || reported === "" ? firstLine(output.replaceAll("MOCKUP_RENDER error:", "")) : reported
  if (BROWSER_GLOBAL.test(message)) {
    return { problems: [], warnings: [`the server render needs a browser (${message}); skipped`] }
  }
  return { problems: located("render", message), warnings: [] }
}

async function agentCheck(
  builds: BuildOutcome[],
  states: (string | undefined)[],
  screen: string,
  browser: string,
): Promise<AgentCheck> {
  const pages = builds.map((built) => built.agentPage)
  const failed = pages.find((page) => page === undefined || "error" in page)
  if (failed !== undefined) {
    const why = "error" in failed ? failed.error.split(/\r?\n/).slice(0, 3).join(" ") : "no agent page was built"
    return { problems: [], warnings: [`the agent check needs @ui-sdk/react/agent in the project (${why}); skipped`] }
  }
  const paths = pages.flatMap((page) => (page !== undefined && "path" in page ? [page.path] : []))
  try {
    // Workaround: a browser that a loaded machine starts too slowly gets one more try.
    const audits = await auditPages(browser, paths).catch(() => auditPages(browser, paths))
    const problems = audits.flatMap((audit, index) => {
      const state = states[index]
      const inState = state === undefined ? "" : ` in the ${state} state`
      return audit.findings.map((finding) => ({
        file: screen,
        line: 1,
        column: 1,
        rule: "agent",
        message: `${findingMessage(finding)}${inState}`,
        ...(finding.kind === FindingKind.possiblyUnconfirmed ? { severity: Severity.warning } : {}),
      }))
    })
    const most = (key: "components" | "controls") => Math.max(...audits.map((audit) => audit[key]))
    const read = `${plural(most("components"), "component")}, ${plural(most("controls"), "control")}`
    return { problems: dedupe(problems), warnings: [], summary: `agent ${read} (${plural(audits.length, "page")})` }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { problems: [], warnings: [`the agent check couldn't run the browser (${message}); skipped`] }
  } finally {
    for (const path of paths) rmSync(path, { force: true })
  }
}

/**
 * Builds and server-renders each state (one undefined entry: the screen without props); the source rules
 * and the type check run once. With a Chrome, Chromium or Edge on the machine, and unless `agent` is false, each
 * state also goes through the agent check.
 */
export async function validateMockup(
  project: MockupProject,
  settings: BuildSettings,
  states: (string | undefined)[] = [settings.state],
  agent = true,
): Promise<ValidateOutcome> {
  const browser = agent ? findBrowser() : null
  const builds: BuildOutcome[] = []
  for (const state of states) {
    const out = outFor(settings.out, state, states)
    // oxlint-disable-next-line no-await-in-loop -- each build writes the same entry file and registry cache
    builds.push(await buildMockup(project, { ...settings, state, out, agent: browser !== null }))
  }
  const build = builds[0]
  if (build === undefined) throw new EnvironmentError("validate needs a state to build")
  const mockup = mockupDirectory(project, settings.name)
  const problems: Problem[] = [...dedupe(builds.flatMap((built) => built.problems)), ...build.parts.problems]
  const allowed = importRule([...project.pathPrefixes, "@registry/"], project.dependencies)
  const publicSpecifiers = sdkPublicSpecifiers(project)
  for (const file of sourceFiles(mockup)) {
    const shown = displayPath(file, settings.cwd)
    const source = readFileSync(file, "utf8")
    problems.push(...sourceProblems(shown, source, allowed))
    problems.push(...sdkImportProblems(shown, source, publicSpecifiers))
  }
  const partFiles = new Set(build.parts.files)
  for (const file of sourceFiles(mockup)) {
    const outsideParts = !partFiles.has(file)
    problems.push(...partStyleProblems(displayPath(file, settings.cwd), readFileSync(file, "utf8"), outsideParts))
  }
  problems.push(...(await typecheck(project, mockup)))
  const rendered: Awaited<ReturnType<typeof smokeRender>>[] = []
  for (const state of states) {
    // oxlint-disable-next-line no-await-in-loop -- each render writes the same runner file
    rendered.push(await smokeRender(project, mockup, settings.cwd, state))
  }
  problems.push(...rendered.flatMap((render) => render.problems))
  const noBrowser = "the agent check needs Chrome, Chromium or Edge (or ESKAIS_MOCKUP_BROWSER set to one); skipped"
  const checked: AgentCheck =
    browser === null
      ? { problems: [], warnings: agent ? [noBrowser] : [] }
      : await agentCheck(builds, states, displayPath(join(mockup, "screen.tsx"), settings.cwd), browser)
  problems.push(...checked.problems)
  const warnings = [
    ...builds.flatMap((built) => built.warnings),
    ...rendered.flatMap((render) => render.warnings),
    ...checked.warnings,
    ...sdkDuplicateWarnings(build.parts.sdkParts, sourceBasenames(projectSourceFiles(project))),
  ]
  const sorted = problems.toSorted(
    (left, right) => left.file.localeCompare(right.file) || left.line - right.line || left.column - right.column,
  )
  return {
    build,
    builds,
    problems: sorted,
    warnings,
    ...(checked.summary === undefined ? {} : { agent: checked.summary }),
  }
}

/**
 * What fails the run: its errors, and with `strict` its warnings too, each as an error (a warning without a place
 * in a file is put on the screen).
 */
export function failures(
  outcome: Pick<ValidateOutcome, "problems" | "warnings">,
  screen: string,
  strict: boolean,
): Problem[] {
  if (!strict) return outcome.problems.filter((problem) => !isWarning(problem))
  const located = outcome.warnings.map((message) => ({ file: screen, line: 1, column: 1, rule: "warning", message }))
  return [...outcome.problems, ...located].map((problem) => ({ ...problem, severity: Severity.error }))
}

function dedupe(problems: Problem[]): Problem[] {
  const seen = new Set<string>()
  return problems.filter((problem) => {
    const key = `${problem.file}:${problem.line}:${problem.column}:${problem.rule}:${problem.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** --out with several states names one file per state: its {state} is replaced, and it must have one. */
export function outFor(
  out: string | undefined,
  state: string | undefined,
  states: (string | undefined)[],
): string | undefined {
  if (out === undefined || state === undefined) return out
  if (out.includes("{state}")) return out.replaceAll("{state}", state)
  if (states.length > 1) {
    throw new EnvironmentError(`--out needs {state} with --state all, like .mockups/<name>/out-{state}-dark.html`)
  }
  return out
}

export function partsSummary(manifest: MockupManifest): string[] {
  const install =
    manifest.install.length === 0
      ? "install none"
      : `install ${manifest.install.length}: ${manifest.install.map((entry) => entry.item).join(", ")}`
  const proposed =
    manifest.proposed.length === 0
      ? "proposed none"
      : `proposed ${manifest.proposed.length}: ${manifest.proposed
          .map((part) => `${part.name} (${part.props.length} ${part.props.length === 1 ? "prop" : "props"})`)
          .join(", ")}`
  const sdkParts =
    manifest.sdkParts.length === 0
      ? "sdkParts none"
      : `sdkParts ${manifest.sdkParts.length}: ${manifest.sdkParts
          .map((entry) => `${entry.part} ← ${entry.primitive}`)
          .join(", ")}`
  const gaps =
    manifest.gaps.length === 0
      ? "gaps none"
      : `gaps ${manifest.gaps.length}: ${manifest.gaps.map((gap) => `${gap.component} (${gap.missing})`).join(", ")}`
  return [install, proposed, sdkParts, gaps]
}
