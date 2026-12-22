import { join } from "node:path"

import { root } from "./apps.mjs"

/** The module `app-sdk adopt` reads its estimates from, written by `--update`. */
export const costsPath = join(root, "packages", "app-sdk", "src", "cli", "adopt-costs.ts")

/** The costs as that module's source, formatted the way `oxfmt` leaves it. */
export function costsModule(costs, version) {
  const keys = ["lines", "gzip", "raw", "registryLines", "testsMoved", "testMs"]
  const entries = Object.entries(costs).flatMap(([pattern, cost]) => [
    `  [AdoptPattern.${pattern}]: {`,
    ...keys.map((key) => `    ${key}: ${String(cost[key])},`),
    `    samples: ${String(cost.samples.length)},`,
    "  },",
  ])
  return [
    "// Spec: written by `node tooling/app-sdk-adoption/run.mjs --update` from the adoption benchmark's baseline: don't edit it.",
    'import { AdoptPattern, type PatternCost } from "./adopt-patterns.ts"',
    "",
    "/** The App SDK version the costs were measured on. */",
    `export const measuredOn = ${JSON.stringify(version)}`,
    "",
    "/**",
    " * What replacing each pattern across an app cost in the benchmark's migrations: each step's change shared among its",
    " * patterns, then the mean of those steps.",
    " */",
    "export const patternCosts: Readonly<Partial<Record<AdoptPattern, PatternCost>>> = {",
    ...entries,
    "}",
    "",
  ].join("\n")
}
