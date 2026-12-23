import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import { QueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { describe, expect, test } from "vitest"

import en from "../../locales/en.json"
import { defineDraft, DraftRestore, DraftStatus, type Draft } from "../../src/entry/features.ts"
import { defineLocale, memoryRouter } from "../../src/index.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { DataLayer } from "../../src/react/index.ts"
import { useDraft, useDraftState } from "../../src/react/entry/features.ts"

type Note = { title: string }
const titleField = () => screen.getByRole<HTMLInputElement>("textbox", { name: "Title" })
const empty: Note = { title: "" }

async function storedNote(title: string) {
  const store = memoryPreferences()
  await defineDraft<Note>({ key: "note:1", persist: store }).save({ title })
  return store
}

function NoteField({ draft }: { draft: Draft<Note> }) {
  const state = useDraftState(draft, empty)
  return (
    <>
      <label>
        Title
        <input value={state.values.title} onChange={(event) => state.set({ title: event.target.value })} />
      </label>
      <output>{state.stored ? "A draft is stored" : "Nothing stored"}</output>
      <button type="button" onClick={() => state.restore()}>
        Restore
      </button>
      <button type="button" onClick={state.discard}>
        Discard
      </button>
    </>
  )
}

describe("useDraftState", () => {
  test("auto puts the stored draft back as it loads, with no DataLayer", async () => {
    const draft = defineDraft<Note>({ key: "note:1", persist: await storedNote("Ideas"), restore: DraftRestore.auto })
    render(<NoteField draft={draft} />)
    await waitFor(() => expect(titleField().value).toBe("Ideas"))
  })

  test("offer keeps the stored draft aside until restore", async () => {
    render(<NoteField draft={defineDraft<Note>({ key: "note:1", persist: await storedNote("Ideas") })} />)
    await screen.findByText("A draft is stored")
    expect(titleField().value).toBe("")
    fireEvent.click(screen.getByRole("button", { name: "Restore" }))
    expect(titleField().value).toBe("Ideas")
  })

  test("set saves each change, and discard forgets it and shows the initial values", async () => {
    const store = memoryPreferences()
    const draft = defineDraft<Note>({ key: "note:1", persist: store })
    render(<NoteField draft={draft} />)
    fireEvent.change(titleField(), { target: { value: "Plan" } })
    await waitFor(() => expect(draft.getSnapshot().status).toBe(DraftStatus.saved))
    expect(await defineDraft<Note>({ key: "note:1", persist: store }).load()).toMatchObject({
      values: { title: "Plan" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Discard" }))
    expect(titleField().value).toBe("")
    expect(await defineDraft<Note>({ key: "note:1", persist: store }).load()).toBeUndefined()
  })

  test("a change made before the draft loads isn't replaced by it", async () => {
    const draft = defineDraft<Note>({ key: "note:1", persist: await storedNote("Ideas"), restore: DraftRestore.auto })
    const { result } = renderHook(() => useDraftState(draft, empty))
    act(() => result.current.set((note) => ({ ...note, title: "Typed" })))
    await waitFor(() => expect(result.current.status).toBe(DraftStatus.saved))
    expect(result.current.values).toEqual({ title: "Typed" })
  })

  test("restore is refused when there's nothing stored", () => {
    const draft = defineDraft<Note>({ key: "note:1" })
    const { result } = renderHook(() => useDraftState(draft, empty))
    expect(result.current.restore()).not.toBe(true)
  })
})

describe("useDraft", () => {
  test("auto gives the stored draft as restored", async () => {
    const store = await storedNote("Ideas")
    const client = new QueryClient()
    const locale = defineLocale("en", { base: en })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DataLayer client={client} router={memoryRouter("/notes/1")} locale={locale}>
        {children}
      </DataLayer>
    )
    const { result } = renderHook(() => useDraft<Note>({ key: "note:1", persist: store, restore: DraftRestore.auto }), {
      wrapper,
    })
    await waitFor(() => expect(result.current.restored?.values).toEqual({ title: "Ideas" }))
    expect(result.current.stored).toBeUndefined()
  })
})
