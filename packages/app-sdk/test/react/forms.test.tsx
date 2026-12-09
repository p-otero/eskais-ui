import { QueryClient } from "@tanstack/react-query"
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, test, vi } from "vitest"
import { z } from "zod"

import en from "../../locales/en.json"
import {
  createSession,
  defineCapability,
  defineFlow,
  defineLocale,
  DialogKind,
  memoryPreferences,
  memoryRouter,
  type DialogEntry,
  type RouterAdapter,
} from "../../src/index.ts"
import { DataLayer, RichText, useCapability, useDialogHost, useDraft, useFlow } from "../../src/react/index.ts"

const locale = defineLocale("en", { base: en })
const noTaxId: { taxId?: string } = {}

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
      {String(current.request.title)}
    </button>
  )
}

function layer(router: RouterAdapter, answer: boolean, seen: DialogEntry[] = []) {
  const client = new QueryClient()
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} router={router} locale={locale} session={createSession({ user: { id: 1 } })}>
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
      request: { title: "Discard your unsaved changes?", confirmLabel: "Discard", destructive: true },
    })
    expect(router.location().pathname).toBe("/orders/7/edit")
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

  test("useCapability words the refusal in the DataLayer's locale", () => {
    const invoice = defineCapability<{ taxId?: string }>({
      id: "invoices.issue",
      requires: (customer) => customer.taxId !== undefined,
      reason: "Add the customer's tax id first.",
    })
    const { result, rerender } = renderHook(({ customer }) => useCapability(invoice, customer), {
      wrapper: layer(memoryRouter(), true),
      initialProps: { customer: noTaxId },
    })
    expect(result.current).toEqual({
      allowed: { allowed: false, reason: "Add the customer's tax id first." },
      enabled: false,
      reason: "Add the customer's tax id first.",
    })
    rerender({ customer: { taxId: "B123" } })
    expect(result.current).toEqual({ allowed: true, enabled: true, reason: undefined })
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
