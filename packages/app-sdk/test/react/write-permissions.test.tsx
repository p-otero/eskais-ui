import { QueryClient } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { expect, test, vi } from "vitest"
import { z } from "zod"

import {
  createSession,
  dataLabelsEn,
  defineErrors,
  defineResource,
  memoryRouter,
  memoryService,
  ResourceAction,
  TargetKind,
} from "../../src/index.ts"
import { DataLayer, useResource, useResourceMutations } from "../../src/react/index.ts"

const note = z.object({ id: z.number(), text: z.string(), locked: z.boolean() })
type Note = z.infer<typeof note>

function setup() {
  const service = memoryService(note, {
    rows: [
      { id: 1, text: "Open", locked: false },
      { id: 2, text: "Locked", locked: true },
    ],
  })
  const notes = defineResource<Note>()({
    schema: note,
    label: { one: "Note", other: "Notes" },
    title: (row) => row.text,
    key: "notes",
    service,
    can: (action, row) =>
      action === ResourceAction.create || row?.locked === true
        ? { allowed: false, reason: action === ResourceAction.create ? "Only editors add notes." : "It's locked." }
        : true,
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const session = createSession({ user: { id: "ana" } })
  const errors = defineErrors({ retry: { attempts: 0 } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataLayer client={client} session={session} router={memoryRouter("/notes")} labels={dataLabelsEn} errors={errors}>
      {children}
    </DataLayer>
  )
  return { service, notes, wrapper }
}

const failure = (run: Promise<unknown>) =>
  run.then(
    () => {
      throw new Error("It ran.")
    },
    (error: unknown) => error,
  )

test("a write the session may not make fails with why and never reaches the service", async () => {
  const { service, notes, wrapper } = setup()
  const create = vi.spyOn(service, "create")
  const { result } = renderHook(() => useResourceMutations(notes), { wrapper })
  const error = await failure(result.current.create({ text: "New" }))
  expect(String(error)).toContain("Only editors add notes")
  expect(create).not.toHaveBeenCalled()
})

test("a rule about the record reads the cached one, and a refused optimistic change never shows", async () => {
  const { service, notes, wrapper } = setup()
  const update = vi.spyOn(service, "update")
  const remove = vi.spyOn(service, "remove")
  const shown: (string | undefined)[] = []
  const { result } = renderHook(
    () => {
      const record = useResource(notes, 2)
      shown.push(record.row?.text)
      return { record, mutations: useResourceMutations(notes) }
    },
    { wrapper },
  )
  await waitFor(() => expect(result.current.record.row).toBeDefined())
  await act(async () => {
    const error = await failure(result.current.mutations.update(2, { text: "Changed" }, { optimistic: true }))
    expect(String(error)).toContain("It's locked")
    expect(String(await failure(result.current.mutations.remove({ kind: TargetKind.ids, ids: [2] })))).toContain(
      "It's locked",
    )
  })
  expect(shown).not.toContain("Changed")
  expect(update).not.toHaveBeenCalled()
  expect(remove).not.toHaveBeenCalled()
})

test("an allowed write goes through", async () => {
  const { notes, wrapper } = setup()
  const { result } = renderHook(() => useResourceMutations(notes), { wrapper })
  await act(async () => {
    await expect(result.current.update(1, { text: "Changed" })).resolves.toMatchObject({ text: "Changed" })
  })
})
