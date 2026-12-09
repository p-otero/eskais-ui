import { describe, expect, test, vi } from "vitest"

import {
  AppActionRefusedError,
  defineDraft,
  DraftPersist,
  FlushOn,
  isStoredDraft,
  memoryPreferences,
  memoryRouter,
} from "../../src/index.ts"

describe("defineDraft", () => {
  test("stores a draft, offers it back, and refuses restore without one", async () => {
    const store = memoryPreferences()
    const draft = defineDraft<{ name: string }>({ key: "customers:new", persist: store })
    expect(draft.options.key).toBe("customers:new")
    expect(draft.checkRestore()).toEqual({ allowed: false, reason: "There's no draft to restore." })
    expect(() => draft.restore()).toThrow(AppActionRefusedError)
    expect(() => draft.restore()).toThrow("[unavailable:restore]")
    await draft.save({ name: "Acme" })
    const loaded = await draft.load()
    expect(loaded?.values).toEqual({ name: "Acme" })
    expect(draft.getSnapshot().stored?.savedAt).toBeInstanceOf(Date)
    expect(draft.checkRestore()).toBe(true)
    const restored = draft.restore()
    expect(isStoredDraft(restored) ? restored.values : undefined).toEqual({ name: "Acme" })
    expect(draft.checkRestore()).not.toBe(true)
    await draft.save({ name: "B" })
    draft.discard()
    expect(await draft.load()).toBeUndefined()
  })

  test("keeps memory drafts across instances of the same key, and guards the router while dirty", async () => {
    await defineDraft<{ a: number }>({ key: "same", persist: DraftPersist.memory }).save({ a: 1 })
    expect((await defineDraft<{ a: number }>({ key: "same" }).load())?.values).toEqual({ a: 1 })
    const router = memoryRouter("/form")
    const ask = vi.fn(() => Promise.resolve(true))
    const draft = defineDraft<object>({ key: "guarded", ask })
    const release = draft.guard(router)
    draft.setDirty(true)
    router.navigate("/away")
    await vi.waitFor(() => expect(router.location().pathname).toBe("/away"))
    expect(ask).toHaveBeenCalledTimes(1)
    release()
  })
})

test("the deprecated watch still flushes on its events", async () => {
  const store = memoryPreferences()
  const target = new EventTarget()
  const draft = defineDraft<{ note: string }>({ key: "watched", persist: store, flushOn: [FlushOn.pagehide] })
  const stop = draft.watch({ target })
  draft.change({ note: "hidden" })
  target.dispatchEvent(new Event("pagehide"))
  await vi.waitFor(async () => expect(await draft.load()).toMatchObject({ values: { note: "hidden" } }))
  stop()
})
