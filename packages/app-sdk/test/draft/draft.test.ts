import { describe, expect, test, vi } from "vitest"

import { ActionRefusedError } from "../../src/index.ts"
import { defineDraft, DraftPersist } from "../../src/entry/features.ts"
import { isStoredDraft } from "../../src/draft/draft.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { memoryRouter } from "../../src/index.ts"
import { allowed, denied } from "../decisions.ts"

describe("defineDraft", () => {
  test("stores a draft, offers it back, and refuses restore without one", async () => {
    const store = memoryPreferences()
    const draft = defineDraft<{ name: string }>({ key: "customers:new", persist: store })
    expect(draft.options.key).toBe("customers:new")
    expect(draft.checkRestore()).toEqual(denied("There's no draft to restore."))
    expect(() => draft.restore()).toThrow(ActionRefusedError)
    expect(() => draft.restore()).toThrow("[unavailable:restore]")
    await draft.save({ name: "Acme" })
    const loaded = await draft.load()
    expect(loaded?.values).toEqual({ name: "Acme" })
    expect(draft.getSnapshot().stored?.savedAt).toBeInstanceOf(Date)
    expect(draft.checkRestore()).toEqual(allowed)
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
    const release = draft.attach({ router })
    draft.setDirty(true)
    router.navigate("/away")
    await vi.waitFor(() => expect(router.location().pathname).toBe("/away"))
    expect(ask).toHaveBeenCalledTimes(1)
    release()
  })
})
