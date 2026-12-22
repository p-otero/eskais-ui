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
    gzip: 278,
    raw: 657,
    registryLines: 0,
    testsMoved: 1,
    testMs: 21,
    samples: 1,
  },
  [AdoptPattern.dataLayer]: {
    lines: 7,
    gzip: 21372,
    raw: 62420,
    registryLines: 2336,
    testsMoved: 0,
    testMs: 0,
    samples: 3,
  },
  [AdoptPattern.errorBody]: {
    lines: 1,
    gzip: 4345,
    raw: 12323,
    registryLines: 0,
    testsMoved: 0.4,
    testMs: 19,
    samples: 3,
  },
  [AdoptPattern.fetchInEffect]: {
    lines: -26,
    gzip: 23962,
    raw: 77806,
    registryLines: 0,
    testsMoved: 1,
    testMs: 53,
    samples: 1,
  },
  [AdoptPattern.handWrite]: {
    lines: 1,
    gzip: 4345,
    raw: 12323,
    registryLines: 0,
    testsMoved: 0.4,
    testMs: 19,
    samples: 3,
  },
  [AdoptPattern.localDraft]: {
    lines: 6,
    gzip: 4079,
    raw: 11979,
    registryLines: 0,
    testsMoved: 0,
    testMs: 0,
    samples: 1,
  },
  [AdoptPattern.mutationHook]: {
    lines: 0,
    gzip: 3092,
    raw: 9407,
    registryLines: 0,
    testsMoved: 0.3,
    testMs: 11,
    samples: 1,
  },
  [AdoptPattern.optimisticUpdate]: {
    lines: -23,
    gzip: -177,
    raw: -374,
    registryLines: 0,
    testsMoved: 0,
    testMs: 6,
    samples: 1,
  },
  [AdoptPattern.polling]: {
    lines: 3,
    gzip: 998,
    raw: 3983,
    registryLines: 0,
    testsMoved: 1,
    testMs: 58,
    samples: 1,
  },
  [AdoptPattern.queryHook]: {
    lines: 16,
    gzip: 42240,
    raw: 137897,
    registryLines: 0,
    testsMoved: 1,
    testMs: 89,
    samples: 1,
  },
  [AdoptPattern.themeToggle]: {
    lines: 1,
    gzip: 79569,
    raw: 227466,
    registryLines: 23408,
    testsMoved: 0,
    testMs: 0,
    samples: 1,
  },
  [AdoptPattern.urlParams]: {
    lines: -26,
    gzip: 23962,
    raw: 77806,
    registryLines: 0,
    testsMoved: 1,
    testMs: 53,
    samples: 1,
  },
}
