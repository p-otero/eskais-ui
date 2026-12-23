/** What `app-sdk adopt` finds in a React project's own code that an App SDK piece can replace. */
export const AdoptPattern = {
  dataLayer: "dataLayer",
  fetchInEffect: "fetchInEffect",
  urlParams: "urlParams",
  handWrite: "handWrite",
  errorBody: "errorBody",
  optimisticUpdate: "optimisticUpdate",
  queryHook: "queryHook",
  mutationHook: "mutationHook",
  bulkWrite: "bulkWrite",
  polling: "polling",
  themeToggle: "themeToggle",
  localDraft: "localDraft",
  inlinePermission: "inlinePermission",
  etagRead: "etagRead",
} as const
export type AdoptPattern = (typeof AdoptPattern)[keyof typeof AdoptPattern]

/**
 * What replacing a pattern cost in the adoption benchmark, the mean of the steps that replaced it across an app: our
 * lines (negative when it removed more than it added), page bytes and registry lines added, and the DOM tests that
 * moved to `createAppTest` with the time that saved.
 */
export type PatternCost = {
  lines: number
  gzip: number
  raw: number
  registryLines: number
  testsMoved: number
  testMs: number
  samples: number
}

/** The App SDK piece that replaces each pattern; `undefined` for one it has none for yet. */
export const adoptPieces: Readonly<Record<AdoptPattern, string | undefined>> = {
  dataLayer: "DataLayer + createDataClient",
  fetchInEffect: "defineResource + useResourceList",
  urlParams: "useView (the view keeps filters, search and page in the URL)",
  handWrite: "useResourceMutations, or defineAction with a request",
  errorBody: "defineErrors() + errorFormat",
  optimisticUpdate: "useResourceMutations().update(…, { optimistic: true })",
  queryHook: "defineResource + useResourceList",
  mutationHook: "defineAction + useAction",
  bulkWrite: 'defineBulkAction(resource, { request: { path: "bulk-close" } }) or { batch }',
  polling: "useResourceCount or useResourceList with refresh: { interval }",
  themeToggle: "defineAppearance + NavAppearanceProvider",
  localDraft: "useDraft",
  inlinePermission: "defineApp({ permissions, me }) + can: ({ has }) => …",
  etagRead: "defineQuery, answering QueryAnswer.unchanged on a 304",
}

/** One place a pattern shows: the 1-based line. */
export type PatternMatch = { pattern: AdoptPattern; line: number }

// Spec: the scan reads the text, not a syntax tree: TypeScript 7 has no JavaScript API, and the package adds no
// dependency for it. Comments are blanked first, keeping every line where it was.
const comments = /\/\*[\s\S]*?\*\/|(?<![:"'\x60\\])\/\/[^\n]*/gu

function blankComments(source: string): string {
  return source.replace(comments, (comment) => comment.replace(/[^\n]/gu, " "))
}

function lineStarts(source: string): number[] {
  const starts = [0]
  for (let at = source.indexOf("\n"); at !== -1; at = source.indexOf("\n", at + 1)) starts.push(at + 1)
  return starts
}

function lineAt(starts: readonly number[], index: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    if ((starts[middle] ?? 0) <= index) low = middle
    else high = middle - 1
  }
  return low + 1
}

function balancedFrom(source: string, open: number): string {
  let depth = 0
  for (let at = open; at < source.length; at += 1) {
    const char = source[at]
    if (char === "(" || char === "{") depth += 1
    else if (char === ")" || char === "}") {
      depth -= 1
      if (depth === 0) return source.slice(open, at + 1)
    }
  }
  return source.slice(open)
}

const stateSetter = /\bset[A-Z]\w*\s*\(/u
const asyncWork = /\bfetch\s*\(|\.then\s*\(|\bawait\b/u

function loadingEffects(source: string): number[] {
  const found: number[] = []
  for (const match of source.matchAll(/\buse(?:Layout)?Effect\s*\(/gu)) {
    const body = balancedFrom(source, match.index + match[0].length - 1)
    if (asyncWork.test(body) && stateSetter.test(body)) found.push(match.index)
  }
  return found
}

type Detector = { pattern: AdoptPattern; find: (source: string, file: string) => number[] }

const each = (expression: RegExp) => (source: string) => [...source.matchAll(expression)].map((match) => match.index)

const draftFile = /draft/iu

const detectors: readonly Detector[] = [
  { pattern: AdoptPattern.fetchInEffect, find: loadingEffects },
  {
    pattern: AdoptPattern.urlParams,
    find: each(/\bhistory\.(?:pushState|replaceState)\s*\(|\blocation\.search\b|\buseSearchParams\s*\(/gu),
  },
  { pattern: AdoptPattern.handWrite, find: each(/\bmethod\s*:\s*["'\x60](?:POST|PUT|PATCH|DELETE)["'\x60]/giu) },
  {
    pattern: AdoptPattern.errorBody,
    find: (source) => (/\.json\s*\(/u.test(source) ? each(/!\s*\w+\.ok\b/gu)(source) : []),
  },
  {
    pattern: AdoptPattern.optimisticUpdate,
    find: each(
      /\bonMutate\s*:|\b(set[A-Z]\w*)\s*\(\s*(\w+)\s*\)[\s\S]{0,300}?\bawait\b[\s\S]{0,300}?\bcatch\b[^{]*\{[^}]*?\b\1\s*\(\s*(?:!\s*\2\b|(?:previous|prev|before|old)\w*)/gu,
    ),
  },
  { pattern: AdoptPattern.queryHook, find: each(/\buse(?:Suspense)?(?:Infinite)?Query\s*\(/gu) },
  { pattern: AdoptPattern.mutationHook, find: each(/\buseMutation\s*\(/gu) },
  {
    pattern: AdoptPattern.bulkWrite,
    find: each(/JSON\.stringify\s*\(\s*\{\s*ids\b|Promise\.all(?:Settled)?\s*\(\s*\w+\.map\s*\(/gu),
  },
  { pattern: AdoptPattern.polling, find: each(/\brefetchInterval\s*:|\bsetInterval\s*\(/gu) },
  {
    pattern: AdoptPattern.themeToggle,
    find: each(/classList\.(?:toggle|add|remove)\s*\(\s*["']dark["']|prefers-color-scheme/gu),
  },
  {
    pattern: AdoptPattern.localDraft,
    find: (source, file) =>
      draftFile.test(file) || /["'\x60][^"'\x60\n]*draft/iu.test(source)
        ? each(/\blocalStorage\.setItem\s*\(/gu)(source)
        : [],
  },
  {
    pattern: AdoptPattern.inlinePermission,
    find: each(
      /\b(?:user|session|me|currentUser|viewer)\??\.(?:role|roles|permissions)\b\s*(?:===|!==|\??\.includes\s*\()/gu,
    ),
  },
  { pattern: AdoptPattern.etagRead, find: each(/["']If-None-Match["']|\.get\s*\(\s*["']ETag["']/giu) },
]

/** Every pattern in one file's source, in the order of its lines; `file` is its path, for the names that tell. */
export function findPatterns(source: string, file: string): PatternMatch[] {
  const text = blankComments(source)
  const starts = lineStarts(text)
  return detectors
    .flatMap((detector) =>
      [...new Set(detector.find(text, file).map((index) => lineAt(starts, index)))].map((line) => ({
        pattern: detector.pattern,
        line,
      })),
    )
    .toSorted((a, b) => a.line - b.line || a.pattern.localeCompare(b.pattern))
}

const appSdkImport = /\bfrom\s+["']@eskais\/app-sdk(?:\/[\w-]+)?["']/u

/** Whether a file already runs on App SDK: its patterns are someone's choice, not left to adopt. */
export function usesAppSdk(source: string): boolean {
  return appSdkImport.test(source)
}
