import { z } from "zod"

import { runGoverned } from "../../src/action/governed.ts"
import { QueryClient } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, expectTypeOf, test, vi } from "vitest"

import en from "../../locales/en.json"
import {
  ActionFailure,
  data,
  defineAction,
  defineBulkAction,
  defineErrors,
  defineLocale,
  defineResource,
  ErrorMessage,
  ErrorReason,
  Idempotency,
  memoryService,
  TargetKind,
  textField,
  type ActionResult,
  type CallContext,
} from "../../src/index.ts"
import { ActionStatus } from "../../src/core/constants.ts"
import { DataLayer, useAction } from "../../src/react/index.ts"

const locale = defineLocale("en", { messages: en })

function layer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const errors = defineErrors({ messageSource: ErrorMessage.server })
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <DataLayer client={client} locale={locale} errors={errors}>
        {children}
      </DataLayer>
    )
  }
}

const answer = z.object({ id: z.string(), text: z.string() })
type Answer = z.infer<typeof answer>
const answers = defineResource("answers", {
  one: "Answer",
  other: "Answers",
  service: memoryService<Answer, string>(answer),
  title: (row) => row.text,
  fields: {
    id: data(z.string()),
    text: textField(),
  },
})
const rows: Answer[] = [
  { id: "a", text: "yes" },
  { id: "b", text: "no" },
  { id: "c", text: "later" },
]

describe("defineBulkAction's batch", () => {
  test("sends every row in one call and keeps each refusal's own sentence", async () => {
    const contexts: CallContext[] = []
    const batch = vi.fn((given: readonly Answer[], _input: { note: string }, context: CallContext) => {
      contexts.push(context)
      return Promise.resolve({ failed: [{ row: given[1]!, error: "Withdrawn a moment ago." }] })
    })
    const send = defineBulkAction<Answer, { note: string }>(answers, {
      id: "answers.send",
      idempotency: Idempotency.key,
      batch,
    })
    const result = await runGoverned(send, { kind: TargetKind.rows, rows }, { note: "n" })
    expect(batch).toHaveBeenCalledOnce()
    expect(batch.mock.calls[0]?.[0]).toEqual(rows)
    expect(result.succeeded).toEqual([rows[0], rows[2]])
    expect(result.failed).toHaveLength(1)
    expect(result.failed[0]?.row).toBe(rows[1])
    expect(result.failed[0]?.error).toMatchObject({
      reason: ErrorReason.conflict,
      serverMessage: "Withdrawn a moment ago.",
    })
    expect(result.idempotencyKey).toBe(contexts[0]?.idempotencyKey)
  })

  test("the server's own records are the succeeded rows when it sends them; a thrown error fails the run", async () => {
    const saved = rows.map((row) => ({ ...row, text: row.text.toUpperCase() }))
    const keep = defineBulkAction<Answer>(answers, {
      id: "answers.keep",
      batch: () => Promise.resolve({ succeeded: saved }),
    })
    expect((await runGoverned(keep, { kind: TargetKind.rows, rows })).succeeded).toBe(saved)
    const down = defineBulkAction<Answer>(answers, {
      id: "answers.down",
      batch: () => Promise.reject(new Error("down")),
    })
    await expect(runGoverned(down, { kind: TargetKind.rows, rows })).rejects.toThrow("down")
  })

  test("a query target runs on every row that matches, but the ones it leaves out", async () => {
    const sent: unknown[][] = []
    const listed = defineResource("listedAnswers", {
      one: "Answer",
      other: "Answers",
      service: memoryService<Answer, string>(answer, { rows }),
      title: (row) => row.text,
      fields: {
        id: data(z.string()),
        text: textField(),
      },
    })
    const send = defineBulkAction<Answer>(listed, {
      id: "answers.query",
      batch: (given) => {
        sent.push(given.map((row) => row.id))
        return Promise.resolve()
      },
    })
    const query = { kind: TargetKind.query, filter: {}, except: ["a"] }
    const result = await runGoverned(send, query, undefined)
    expect(sent).toEqual([["b", "c"]])
    expect(result.succeeded).toHaveLength(2)
  })
})

describe("useAction's run and submit", () => {
  test("run takes the action's input type, and an action without input takes none", () => {
    const typed = defineAction<{ id: string }, number>({ id: "typed", run: () => Promise.resolve(1) })
    const bare = defineAction({ id: "bare", run: () => Promise.resolve("done") })
    const { result } = renderHook(() => ({ typed: useAction(typed), bare: useAction(bare) }), { wrapper: layer() })
    expectTypeOf(result.current.typed.run).parameter(0).toEqualTypeOf<{ id: string }>()
    expectTypeOf(result.current.typed.run).returns.toEqualTypeOf<Promise<ActionResult<number>>>()
    expectTypeOf(result.current.bare.run).toBeCallableWith()
    expect(result.current.typed.errorText).toBeUndefined()
    // @ts-expect-error -- the input is the action's, not anything
    void result.current.typed.run({ name: "x" }).catch(() => undefined)
  })

  test("submit never rejects: the failure is in errorText, the server's sentence under messageSource server", async () => {
    const unhandled = vi.fn()
    process.on("unhandledRejection", unhandled)
    const retry = defineAction<{ id: string }, string>({
      id: "answers.retry",
      run: () =>
        Promise.reject(
          Object.assign(new Error("Conflict"), { status: 409, body: { error: "The thread is archived." } }),
        ),
    })
    const { result } = renderHook(() => useAction(retry), { wrapper: layer() })
    let value: ActionResult<string> | undefined
    await act(async () => {
      value = await result.current.run({ id: "m" })
    })
    expect(value).toMatchObject({ ok: false, reason: ActionFailure.unexpected, message: "The thread is archived." })
    expect(result.current.status).toBe(ActionStatus.error)
    expect(result.current.errorText).toBe("The thread is archived.")
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)))
    process.off("unhandledRejection", unhandled)
    expect(unhandled).not.toHaveBeenCalled()
  })

  test("submit resolves with the result on success", async () => {
    const ok = defineAction<{ id: string }, string>({
      id: "answers.ok",
      run: () => Promise.resolve("sent"),
    })
    const { result } = renderHook(() => useAction(ok), { wrapper: layer() })
    await act(async () => {
      expect(await result.current.run({ id: "m" })).toEqual({ ok: true, value: "sent" })
    })
    expect(result.current.result).toBe("sent")
  })
})
