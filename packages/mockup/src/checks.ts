import { isJsxFile, maskSource } from "./lexer"

/** How a problem counts: an error fails the command; a warning fails it only with --strict. */
export const Severity = { error: "error", warning: "warning" } as const
export type Severity = (typeof Severity)[keyof typeof Severity]

export type Problem = {
  file: string
  line: number
  column: number
  rule: string
  message: string
  /** An error when absent. */
  severity?: Severity
}

export const DEFAULT_MAX_PROBLEMS = 20

const VIEWPORT_HEIGHT_UNIT = /\b\d+(\.\d+)?[dls]?vh\b|\b(min-|max-)?h-(screen|[dls]?vh)\b/
const VIEWPORT_HEIGHT_UNITS = new RegExp(VIEWPORT_HEIGHT_UNIT.source, "g")
const REACT_DEV_BANNER = /Download the React DevTools[^"`]{0,40}/
const TEMPLATE_PLACEHOLDER = /data-mockup-attributes|<!--mockup-(style|script)-->|\{\{title\}\}/

const BARE_CONTROLS = /<(button|input|select|textarea)\b/g
const NETWORK_CALL = /\bfetch\s*\(|\b(?:XMLHttpRequest|WebSocket|EventSource)\b/g
// Spec: a reference to fetch that doesn't call it at once (fetch?.(), window.fetch, const f = fetch), and sendBeacon.
const NETWORK_REFERENCE =
  /\b(?:window|globalThis|self)\s*\??\.\s*fetch\b(?!\s*\()|(?<![\w$.])(?<!\btypeof\s+)fetch\b(?!\s*(?:\(|\??:|=(?!=)))|\bsendBeacon\b/g
const CREATED_CONTROLS = /\b(?:createElement|jsxs?|jsxDEV)\s*\(\s*(["'`])(\s*)\1/dg
const CONTROL_TAG = /^(button|input|select|textarea)$/
const IMPORT_SPECIFIER =
  /\bimport\s+(?:type\s+)?(?:[^"'`;]*?\bfrom\s*)?["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']/dg
const REEXPORT_SPECIFIER = /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*["']([^"']+)["']/dg
const PALETTE_COLORS =
  /(?<![\w-])(?:[\w-]+:)*!?(?:bg|text|border(?:-[xytrblse])?|ring|ring-offset|fill|stroke|from|via|to|outline|decoration|divide|shadow|accent|caret|placeholder|inset-shadow|inset-ring)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)(?:\/\d+)?(?![\w-])/g
const MORE_ARBITRARY_VALUES =
  /\b(?:z|duration|delay|opacity|font|shadow|border|ring|outline|blur|scale|rotate)-\[[^\]\n]+\]/g
const RAWS =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|decoration|divide|shadow|accent|caret|placeholder)-(?:white|black)\b|\b(?:bg|text|border|ring|fill|stroke|from|via|to|outline|decoration|divide|shadow|accent|caret|placeholder)-\[[^\]\n]*?(?:#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(|oklch\(|color\()|\b(?:color|background|backgroundColor|borderColor|fill|stroke)\s*:\s*["'](?:#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(|oklch\()/g
const ARBITRARY_VALUES =
  /\b(?:w|h|size|min-w|min-h|max-w|max-h|p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|space-x|space-y|inset|top|right|bottom|left|start|end|text|leading|tracking|rounded|basis|grid-cols|grid-rows|translate-x|translate-y)-\[[^\]\n]+\]/g
const ALLOWED_ARBITRARY = new Set(["max-h-[calc(100%-2rem)]", "w-[calc(100%-2rem)]"])

export type ImportedSpecifier = { specifier: string; line: number; column: number }

function specifierAt(source: string, match: RegExpExecArray): string {
  const range = match.indices?.[1] ?? match.indices?.[2]
  return range === undefined ? "" : source.slice(range[0], range[1])
}

function codeOnly(file: string, source: string): string {
  return maskSource(source, { strings: true, jsx: isJsxFile(file) })
}

function withoutComments(file: string, source: string): string {
  return maskSource(source, { strings: false, jsx: isJsxFile(file) })
}

/** The imports of a source file, leaving out any `import` written in a comment or a string. */
export function importsOf(source: string, file = "source.tsx"): ImportedSpecifier[] {
  return [...codeOnly(file, source).matchAll(IMPORT_SPECIFIER)].map((match) => ({
    specifier: specifierAt(source, match),
    ...position(source, match.index),
  }))
}

/** The modules a source file re-exports from (`export … from "x"`), leaving out comments and strings. */
export function reexportsOf(source: string, file = "source.tsx"): ImportedSpecifier[] {
  return [...codeOnly(file, source).matchAll(REEXPORT_SPECIFIER)].map((match) => ({
    specifier: specifierAt(source, match),
    ...position(source, match.index),
  }))
}

export function viewportHeightUnit(page: string): string | undefined {
  return page.match(VIEWPORT_HEIGHT_UNIT)?.[0]
}

export function reactDevBanner(bundle: string): string | undefined {
  return bundle.match(REACT_DEV_BANNER)?.[0]
}

export function pageProblems(page: string): string[] {
  const markup = page
    .replaceAll(/<script\b(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/gi, "")
    .replaceAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
  const styles = [...page.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]).join("\n")
  const problems: string[] = []
  if (/<script[^>]+src=/i.test(markup)) problems.push("still loads an external script")
  if (/<link[^>]+rel="?(stylesheet|preload|modulepreload)/i.test(markup)) {
    problems.push("still loads an external stylesheet")
  }
  if (/<img[^>]+src="?(?!data:)/i.test(markup)) problems.push("still loads an external image")
  if (/@import\b/i.test(styles)) problems.push("still imports a stylesheet")
  if (/url\((?!\s*["']?(?:data:|#))/i.test(styles)) problems.push("still loads an asset that is not inlined")
  if (TEMPLATE_PLACEHOLDER.test(page)) problems.push("still has a template placeholder")
  return problems
}

export function position(source: string, index: number): { line: number; column: number } {
  const before = source.slice(0, Math.max(0, index))
  return { line: before.split("\n").length, column: index - before.lastIndexOf("\n") }
}

function matches(
  source: string,
  pattern: RegExp,
  build: (match: RegExpExecArray) => { rule: string; message: string; severity?: Severity } | null,
): Omit<Problem, "file">[] {
  const found: { at: number; problem: Omit<Problem, "file"> }[] = []
  for (const match of source.matchAll(pattern)) {
    const built = build(match)
    if (built === null) continue
    found.push({ at: match.index, problem: { ...built, ...position(source, match.index) } })
  }
  return found.toSorted((left, right) => left.at - right.at).map((entry) => entry.problem)
}

function importName(specifier: string): string {
  return specifier.startsWith("@") ? specifier.split("/").slice(0, 2).join("/") : (specifier.split("/")[0] ?? "")
}

export function importRule(prefixes: string[], dependencies: Set<string>): (specifier: string) => boolean {
  return (specifier) => {
    if (specifier.startsWith(".")) return true
    if (prefixes.some((prefix) => specifier.startsWith(prefix))) return true
    return dependencies.has(importName(specifier))
  }
}

function networkReference(text: string): string {
  if (text.includes("sendBeacon")) return "navigator.sendBeacon sends a request"
  return `${text.replaceAll(/\s+/g, "")} reaches fetch without calling it here, so the network check can't follow it`
}

export function sourceProblems(file: string, source: string, allowed: (specifier: string) => boolean): Problem[] {
  const code = codeOnly(file, source)
  const importProblem = (specifier: string, severity?: Severity) =>
    allowed(specifier)
      ? null
      : {
          rule: "import-specifier",
          message: `"${specifier}" is not the project's: import through an alias, a relative path or a dependency`,
          ...(severity === undefined ? {} : { severity }),
        }
  const problems = [
    ...matches(code, NETWORK_REFERENCE, (match) => ({
      rule: "no-network",
      message: `${networkReference(match[0])}; a mockup is one offline file`,
      severity: Severity.warning,
    })),
    ...matches(code, CREATED_CONTROLS, (match) => {
      const range = match.indices?.[2]
      const tag = range === undefined ? "" : source.slice(range[0], range[1]).trim()
      return CONTROL_TAG.test(tag)
        ? {
            rule: "bare-control",
            message: `a bare ${tag} created without JSX is invisible to agents and unstyled; use the project's own control part`,
            severity: Severity.warning,
          }
        : null
    }),
    ...matches(code, REEXPORT_SPECIFIER, (match) => importProblem(specifierAt(source, match), Severity.warning)),
    ...matches(code, NETWORK_CALL, (match) => ({
      rule: "no-network",
      message: `${match[0].replace(/\s+$/, "")} calls the network; a mockup is one offline file`,
    })),
    ...matches(code, BARE_CONTROLS, (match) => ({
      rule: "bare-control",
      message: `a bare <${match[1] ?? "button"}> is invisible to agents and unstyled; use the project's own control part`,
    })),
    ...matches(code, IMPORT_SPECIFIER, (match) => importProblem(specifierAt(source, match))),
  ]
  return problems
    .map((problem) => ({ ...problem, file }))
    .toSorted((left, right) => left.line - right.line || left.column - right.column)
}

export function sdkImportProblems(file: string, source: string, publicSpecifiers: Set<string>): Problem[] {
  const found = [
    ...importsOf(source, file).map((imported) => ({ ...imported, severity: Severity.error })),
    ...reexportsOf(source, file).map((imported) => ({ ...imported, severity: Severity.warning })),
  ]
  return found
    .filter(({ specifier }) => specifier.startsWith("@ui-sdk/") && !publicSpecifiers.has(specifier))
    .map(({ specifier, line, column, severity }) => {
      const bare = !specifier.slice("@ui-sdk/".length).includes("/")
      const problem: Problem = {
        file,
        line,
        column,
        rule: "sdk-subpath",
        message: bare
          ? `import @ui-sdk from a public subpath, like "${specifier}/dialog"`
          : `"${specifier}" is not a public @ui-sdk subpath of an installed package`,
      }
      return severity === Severity.warning ? { ...problem, severity } : problem
    })
    .toSorted((left, right) => left.line - right.line || left.column - right.column)
}

/**
 * Only the mockup's own files: an installed block may size itself to the viewport (Shell sets
 * --shell-height: 100dvh), and the bundle and stylesheet carry every installed component.
 */
export function viewportProblems(file: string, source: string): Problem[] {
  return matches(withoutComments(file, source), VIEWPORT_HEIGHT_UNITS, (match) => ({
    rule: "viewport-unit",
    message: `${match[0]} is a viewport height unit; size the screen from its container (h-full, min-h-full)`,
  })).map((problem) => ({ ...problem, file }))
}

const COLOR_VALUE = /#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(|oklch\(|color\(/

/**
 * The style rules: raw colours and arbitrary sizes, and (as warnings) palette colours and the other arbitrary values.
 * In `parts/` the first two are errors; with `warningsOnly`, for the screen and the mockup's other files, every rule
 * is a warning.
 */
export function partStyleProblems(file: string, source: string, warningsOnly = false): Problem[] {
  const code = withoutComments(file, source)
  const outsideParts = warningsOnly ? { severity: Severity.warning } : {}
  const problems = [
    ...matches(code, RAWS, (match) => ({
      rule: "shadcn/no-raw-colors",
      message: `${match[0]} is a raw colour; use a theme token (bg-card, text-muted-foreground, border-input)`,
      ...outsideParts,
    })),
    ...matches(code, PALETTE_COLORS, (match) => ({
      rule: "shadcn/no-raw-colors",
      message: `${match[0]} is a palette colour, the same in every theme; use a theme token (bg-primary, text-muted-foreground, bg-destructive)`,
      severity: Severity.warning,
    })),
    ...matches(code, ARBITRARY_VALUES, (match) =>
      ALLOWED_ARBITRARY.has(match[0]) || COLOR_VALUE.test(match[0])
        ? null
        : {
            rule: "shadcn/no-arbitrary-values",
            message: `${match[0]} is an arbitrary size; use the Tailwind scale or a theme token`,
            ...outsideParts,
          },
    ),
    ...matches(code, MORE_ARBITRARY_VALUES, (match) =>
      COLOR_VALUE.test(match[0])
        ? null
        : {
            rule: "shadcn/no-arbitrary-values",
            message: `${match[0]} is an arbitrary value; use the Tailwind scale or a theme token`,
            severity: Severity.warning,
          },
    ),
  ]
  return problems
    .map((problem) => ({ ...problem, file }))
    .toSorted((left, right) => left.line - right.line || left.column - right.column)
}

export function isWarning(problem: Problem): boolean {
  return problem.severity === Severity.warning
}

export function formatProblem(problem: Problem): string {
  return `${problem.file}:${problem.line}:${problem.column} ${problem.rule} ${problem.message}`
}

export function formatProblems(problems: Problem[], max: number): string[] {
  const shown = problems.slice(0, max).map(formatProblem)
  if (problems.length > max) shown.push(`… ${problems.length - max} more problems (raise --max to see them)`)
  return shown
}
