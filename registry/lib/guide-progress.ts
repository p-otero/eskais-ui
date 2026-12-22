import { createLocalStorage } from "@ui-sdk/core"

import { isOneOf, isRecord } from "@/lib/narrow"
import type { Guide } from "@/lib/guide"

/** Who did a step of a guide. */
const GuideDoer = {
  person: "person",
  guide: "guide",
  already: "already",
  skipped: "skipped",
} as const
type GuideDoer = (typeof GuideDoer)[keyof typeof GuideDoer]

/** Which steps of a guide are done and who did each, by step id. */
type GuideProgress = Record<string, GuideDoer>

/** Where an app keeps how far a person got: a browser, or their account. */
type GuideStorage = {
  get: (guide: string) => GuideProgress | Promise<GuideProgress>
  set: (guide: string, progress: GuideProgress) => void | Promise<void>
}

/** Reads saved progress, leaving out whatever it can't make sense of. */
function parseGuideProgress(value: unknown): GuideProgress {
  if (!isRecord(value)) return {}
  const doers = Object.values(GuideDoer)
  return Object.fromEntries(
    Object.entries(value).flatMap(([id, doer]): [string, GuideDoer][] => (isOneOf(doers, doer) ? [[id, doer]] : [])),
  )
}

/** Keeps how far the person got in this browser, so they can leave a guide and come back another day. */
function createGuideStorage(key = "page-guide"): GuideStorage {
  const storageOf = (guide: string) => createLocalStorage(`${key}:${guide}`)
  return {
    get: (guide) => {
      const saved = storageOf(guide).get()
      if (saved === null) return {}
      try {
        return parseGuideProgress(JSON.parse(saved))
      } catch {
        return {}
      }
    },
    set: (guide, progress) => {
      storageOf(guide).set(JSON.stringify(progress))
    },
  }
}

type ProgressByGuide = Readonly<Record<string, GuideProgress>>

/** What the storage holds, once read, and what this visit has changed since. */
function createGuideBook(storage: GuideStorage) {
  const listeners = new Set<() => void>()
  let progress: ProgressByGuide | null = null
  const set = (next: ProgressByGuide) => {
    progress = next
    for (const listener of listeners) listener()
  }
  return {
    get: () => progress,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    read: async (guides: readonly string[]) => {
      const entries = await Promise.all(
        guides.map(async (id): Promise<[string, GuideProgress]> => [id, await storage.get(id)]),
      )
      set({ ...Object.fromEntries(entries), ...progress })
    },
    keep: (guide: string, next: GuideProgress) => {
      set({ ...progress, [guide]: next })
      void storage.set(guide, next)
    },
  }
}

type GuideBook = ReturnType<typeof createGuideBook>

/** The index of the first step that's left, or -1. A step the guide gained since counts as left. */
function nextStepOf({ steps }: Guide, progress: GuideProgress) {
  return steps.findIndex(({ step }) => progress[step.id] === undefined)
}

export { createGuideBook, createGuideStorage, GuideDoer, nextStepOf, parseGuideProgress }
export type { GuideBook, GuideProgress, GuideStorage, ProgressByGuide }
