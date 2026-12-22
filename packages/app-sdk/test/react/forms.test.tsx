import { QueryClient } from "@tanstack/react-query"
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, expectTypeOf, test, vi } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import {
  data,
  defineAction,
  defineApp,
  defineLocale,
  defineResource,
  memoryRouter,
  memoryService,
  textField,
  type DialogEntry,
  type RouterAdapter,
} from "../../src/index.ts"
import { defineFlow, DraftRestore, DraftStatus } from "../../src/entry/features.ts"
import { DialogKind } from "../../src/index.ts"
import { memoryPreferences } from "../../src/entry/settings.ts"
import { DataLayer, RichText, useAction } from "../../src/react/index.ts"
import { useDialogHost } from "../../src/react/index.ts"
import { useDraft, useFlow } from "../../src/react/entry/features.ts"
import { allowed, denied } from "../decisions.ts"

const locale = defineLocale("en", { base: en })
const customer = z.object({ id: z.number(), taxId: z.string().optional() })
type Customer = z.infer<typeof customer>
const customers = defineResource<Customer>()("customers", {
  one: "Customer",
  other: "Customers",
  schema: customer,
  service: memoryService(customer),
  title: (row) => row.taxId ?? String(row.id),
  fields: {
    id: data(z.number()),
    taxId: textField(),
  },
})
const noTaxId: Customer = { id: 1 }

function Host({ answer, seen }: { answer: boolean; seen: DialogEntry[] }) {
  const { current, settle } = useDialogHost()
  if (!current) return null
  return (
    <button
      type="button"
      onClick={() => {
        seen.push(current)
        settle(current.id, answer)
      }}
    >
      {current.kind === DialogKind.action ? current.request.action.id : String(current.request.title)}
    </button>
  )
}

function layer(router: RouterAdapter, answer: boolean, seen: DialogEntry[] = []) {
  const client = new QueryClient()
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} router={router} locale={locale} app={defineApp()} user={{ id: 1 }}>
        {children}
        <Host answer={answer} seen={seen} />
      </DataLayer>
    )
  }
}

function TermsLink({ onFollow, children }: { onFollow: () => void; children?: ReactNode }) {
  return (
    <a href="/terms" onClick={onFollow}>
      {children}
    </a>
  )
}

describe("forms in React", () => {
  test("useDraft's guard asks with the DataLayer's confirm before in-app navigation", async () => {
    const router = memoryRouter("/orders/7/edit")
    const seen: DialogEntry[] = []
    const { result } = renderHook(() => useDraft<{ note: string }>({ key: "orders:7", guard: true }), {
      wrapper: layer(router, false, seen),
    })
    act(() => result.current.draft?.setDirty(true))
    act(() => router.navigate("/orders"))
    fireEvent.click(await screen.findByRole("button", { name: "Discard your unsaved changes?" }))
    await waitFor(() => expect(seen).toHaveLength(1))
    expect(seen[0]).toMatchObject({
      kind: DialogKind.confirm,
      request: { title: "Discard your unsaved changes?", confirmLabel: "Discard", tone: "destructive" },
    })
    expect(router.location().pathname).toBe("/orders/7/edit")
  })

  test("useDraft binds a text field: the value it holds, saved on blur and put back on the next visit", async () => {
    const store = memoryPreferences()
    const router = memoryRouter("/orders/7")
    const options = { key: "order-note:7", persist: store, restore: DraftRestore.auto }
    function Note() {
      const note = useDraft<{ text: string }>(options)
      return <textarea aria-label="Note" {...note.bind("text")} />
    }
    const first = render(<Note />, { wrapper: layer(router, true) })
    fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: "Call first" } })
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" }).value).toBe("Call first")
    fireEvent.blur(screen.getByRole("textbox", { name: "Note" }))
    await waitFor(async () => expect(await store.get("order-note:7")).toMatchObject({ values: { text: "Call first" } }))
    first.unmount()
    render(<Note />, { wrapper: layer(router, true) })
    await waitFor(() =>
      expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Note" }).value).toBe("Call first"),
    )
  })

  test("useDraft's value is the last change, and bind() takes a string draft whole", () => {
    const router = memoryRouter("/")
    const { result } = renderHook(() => useDraft<string>({ key: "reply" }), { wrapper: layer(router, true) })
    expect(result.current.value).toBeUndefined()
    expect(result.current.bind().value).toBe("")
    act(() => result.current.change("Thanks"))
    expect(result.current.value).toBe("Thanks")
    expect(result.current.bind().value).toBe("Thanks")
    expect(result.current.status).toBe(DraftStatus.dirty)
  })

  test("useDraft's value is a Partial until initial values make it whole, and bind fills one field", () => {
    const router = memoryRouter("/")
    type Note = { title: string; body: string }
    const seen: unknown[] = []
    function Partly() {
      const note = useDraft<Note>({ key: "note" })
      expectTypeOf(note.value).toEqualTypeOf<Partial<Note> | undefined>()
      seen.push(note.value)
      return <input aria-label="Title" {...note.bind("title")} />
    }
    function Whole() {
      const note = useDraft<Note>({ key: "note-2" }, { title: "", body: "" })
      expectTypeOf(note.value).toEqualTypeOf<Note>()
      seen.push(note.value)
      return <textarea aria-label="Body" {...note.bind("body")} />
    }
    render(
      <>
        <Partly />
        <Whole />
      </>,
      { wrapper: layer(router, true) },
    )
    fireEvent.change(screen.getByRole("textbox", { name: "Title" }), { target: { value: "C" } })
    fireEvent.change(screen.getByRole("textbox", { name: "Body" }), { target: { value: "R" } })
    expect(seen).toContainEqual({ title: "C" })
    expect(seen).toContainEqual({ title: "", body: "" })
    expect(seen).toContainEqual({ title: "", body: "R" })
  })

  test("useFlow moves through the steps and resumes on the next mount", async () => {
    const store = memoryPreferences()
    const flow = defineFlow<{ name?: string | undefined }>({
      id: "customer",
      schema: z.object({ name: z.string().optional() }),
      persist: store,
      steps: [
        { id: "details", label: "Details" },
        { id: "review", label: "Review" },
      ],
      run: () => Promise.resolve(),
    })
    const router = memoryRouter("/customers/new")
    const first = renderHook(() => useFlow(flow), { wrapper: layer(router, true) })
    act(() => first.result.current.run.change({ name: "Acme" }))
    await act(async () => {
      expect(await first.result.current.run.next()).toBe(true)
    })
    expect(first.result.current.step).toBe("review")
    await first.result.current.run.draft.flush()
    first.unmount()
    const second = renderHook(() => useFlow(flow), { wrapper: layer(router, true) })
    await waitFor(() => expect(second.result.current.step).toBe("review"))
    expect(second.result.current.values).toEqual({ name: "Acme" })
  })

  test("useAction's decision carries the can's refusal and follows the target", () => {
    const issue = defineAction(customers, {
      id: "invoices.issue",
      can: ({ row }) => row?.taxId !== undefined || { allowed: false, reason: "Add the customer's tax id first." },
      run: () => Promise.resolve(),
    })
    const { result, rerender } = renderHook(({ customer: shown }) => useAction(issue, { on: shown }).decision, {
      wrapper: layer(memoryRouter(), true),
      initialProps: { customer: noTaxId },
    })
    expect(result.current).toEqual(denied("Add the customer's tax id first."))
    rerender({ customer: { id: 1, taxId: "B123" } })
    expect(result.current).toEqual(allowed)
  })

  test("RichText puts the element inside the sentence", () => {
    const follow = vi.fn()
    render(
      <p>
        <RichText text="I accept the <link>terms</link>." tags={{ link: <TermsLink onFollow={follow} /> }} />
      </p>,
    )
    expect(screen.getByRole("link", { name: "terms" }).getAttribute("href")).toBe("/terms")
    expect(screen.getByRole("paragraph").textContent).toBe("I accept the terms.")
  })
})
