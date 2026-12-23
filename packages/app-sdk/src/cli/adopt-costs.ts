// Spec: written by `node tooling/app-sdk-adoption/run.mjs --update` from the adoption benchmark's baseline: don't edit it.
import { AdoptPattern, type PatternCost } from "./adopt-patterns.ts"

/** The App SDK version the costs were measured on. */
export const measuredOn = "0.13.0"

/**
 * What replacing each pattern across an app cost in the benchmark's migrations: each step's change shared among its
 * patterns, then the mean of those steps.
 */
export const patternCosts: Readonly<Partial<Record<AdoptPattern, PatternCost>>> = {
  [AdoptPattern.bulkWrite]: {
    lines: -7,
    gzip: 321,
    raw: 658,
    registryLines: 0,
    testsMoved: 1,
    testMs: 43,
    samples: 1,
  },
  [AdoptPattern.dataLayer]: {
    lines: 7,
    gzip: 21364,
    raw: 62279,
    registryLines: 2409,
    testsMoved: 0,
    testMs: 0,
    samples: 3,
  },
  [AdoptPattern.errorBody]: {
    lines: 1,
    gzip: 4620,
    raw: 12978,
    registryLines: 0,
    testsMoved: 0.4,
    testMs: 25,
    samples: 3,
  },
  [AdoptPattern.fetchInEffect]: {
    lines: -21,
    gzip: 23829,
    raw: 73523,
    registryLines: 0,
    testsMoved: 1,
    testMs: 54,
    samples: 1,
  },
  [AdoptPattern.handWrite]: {
    lines: 1,
    gzip: 4620,
    raw: 12978,
    registryLines: 0,
    testsMoved: 0.4,
    testMs: 25,
    samples: 3,
  },
  [AdoptPattern.localDraft]: {
    lines: 6,
    gzip: 3839,
    raw: 11151,
    registryLines: 0,
    testsMoved: 0,
    testMs: 0,
    samples: 1,
  },
  [AdoptPattern.mutationHook]: {
    lines: 0,
    gzip: 3251,
    raw: 9731,
    registryLines: 0,
    testsMoved: 0.3,
    testMs: 6,
    samples: 1,
  },
  [AdoptPattern.optimisticUpdate]: {
    lines: -23,
    gzip: -173,
    raw: -374,
    registryLines: 0,
    testsMoved: 0,
    testMs: 4,
    samples: 1,
  },
  [AdoptPattern.polling]: {
    lines: 3,
    gzip: 892,
    raw: 3971,
    registryLines: 0,
    testsMoved: 1,
    testMs: 26,
    samples: 1,
  },
  [AdoptPattern.queryHook]: {
    lines: 26,
    gzip: 42236,
    raw: 130436,
    registryLines: 0,
    testsMoved: 1,
    testMs: 106,
    samples: 1,
  },
  [AdoptPattern.themeToggle]: {
    lines: 1,
    gzip: 79879,
    raw: 228243,
    registryLines: 24108,
    testsMoved: 0,
    testMs: 0,
    samples: 1,
  },
  [AdoptPattern.urlParams]: {
    lines: -21,
    gzip: 23829,
    raw: 73523,
    registryLines: 0,
    testsMoved: 1,
    testMs: 54,
    samples: 1,
  },
}
