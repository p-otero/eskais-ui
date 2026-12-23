type Graph = {
  files: string[]
  imports: Map<string, Set<string>>
  closure: (entries: Iterable<string>, options?: { lazy?: boolean }) => Set<string>
  dependents: (entries: Iterable<string>) => Set<string>
}
type Changed = { status: string; path: string }
type PerfSelection = {
  all: boolean
  labels: string[]
  layers: string[]
  firstScreens: string[]
  vitals: string[]
  bundles: string[]
  appSdkEntries: string[]
}
type Shard = { suite: "showcase" | "compiler"; shard: string; checks: string; minutes: number }
type Plan = {
  full: boolean
  reasons: string[]
  changed: string[]
  items: string[]
  tests: "all" | string[]
  checks: { showcase: string[]; compiler: string[] }
  shards: Shard[]
  perf: "all" | PerfSelection
  perfParts: string[]
  jobs: Record<"consumer" | "mockup" | "site" | "next" | "adoption" | "perf" | "screenshots", boolean>
  why: Record<string, string[]>
}

export declare const globalTriggers: string[]
export declare function select(options: {
  changed: Changed[]
  full?: string
  graph?: Graph
  read?: (file: string) => string
  base?: (file: string) => string
}): Plan
export declare function checkCoverage(
  graph: Graph,
  read: (file: string) => string,
): { coverage: Map<string, { demos: string[]; scenarios: string[]; files: Set<string> }> }
export declare function derivedGlobals(
  graph: Graph,
  registry: ReturnType<typeof registryItems>,
): { file: string; items: number }[]
export declare function registryItems(read: (file: string) => string): {
  items: Map<string, { files: string[]; dependencies: string[]; json: string }>
  dependents: Map<string, Set<string>>
}
export declare function summary(plan: Plan): string
