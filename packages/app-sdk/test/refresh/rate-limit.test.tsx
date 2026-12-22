import { focusManager, QueryClient } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import {
  data,
  defineApp,
  defineErrors,
  defineLocale,
  defineResource,
  ErrorReason,
  memoryService,
  serviceError,
  ServiceErrorKind,
  ServiceFailure,
  textField,
  type Locale,
} from "../../src/index.ts"
import { Operation } from "../../src/index.ts"
import { pollDelay, rateLimitedUntil } from "../../src/refresh/rate-limit.ts"
import { pollUntil } from "../../src/async/poll.ts"
import { useNewRowsCount } from "../../src/react/hooks/use-new-rows-count.ts"
import { DataLayer, useResourceCount, useResourceList } from "../../src/react/index.ts"

const tooMany = (retryAfterSeconds?: number) =>
  new ServiceFailure(
    serviceError(ServiceErrorKind.server, "Too many requests.", {
      status: 429,
      code: "rate_limited",
      ...(retryAfterSeconds === undefined ? {} : { retryAt: Date.now() + retryAfterSeconds * 1000 }),
    }),
  )

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2027-03-15T09:00:00Z") })
})

afterEach(() => {
  vi.useRealTimers()
})

describe("rateLimitedUntil and pollDelay", () => {
  test("read a 429's Retry-After, now without one, nothing for other errors", () => {
    const now = Date.now()
    expect(rateLimitedUntil(tooMany(3))).toBe(now + 3000)
    expect(rateLimitedUntil(tooMany())).toBe(now)
    expect(rateLimitedUntil({ status: 429 })).toBe(now)
    expect(rateLimitedUntil(serviceError(ServiceErrorKind.server, "Boom", { status: 500 }))).toBeUndefined()
    expect(pollDelay(5000, now + 8000, now)).toBe(8000)
    expect(pollDelay(5000, now + 1000, now)).toBe(5000)
    expect(pollDelay(5000, undefined, now)).toBe(5000)
  })
})

describe("defineErrors run", () => {
  test("a rate-limited query waits for Retry-After before its retry, and leaves a far one to the caller", async () => {
    const errors = defineErrors()
    const answers = [tooMany(3), "ok"]
    const call = vi.fn(() => {
      const next = answers.shift()
      return next instanceof ServiceFailure ? Promise.reject(next) : Promise.resolve(next)
    })
    const running = errors.run(call, { operation: Operation.query })
    await vi.advanceTimersByTimeAsync(2900)
    expect(call).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(await running).toBe("ok")
    expect(call).toHaveBeenCalledTimes(2)

    const far = vi.fn(() => Promise.reject(tooMany(60)))
    const failing = errors.run(far, { operation: Operation.query }).catch((error: unknown) => error)
    expect(errors.classify(await failing).reason).toBe(ErrorReason.rateLimited)
    expect(far).toHaveBeenCalledTimes(1)
  })
})

describe("pollUntil", () => {
  test("a rate-limited read waits for its Retry-After and polls on", async () => {
    const answers: (string | ServiceFailure)[] = ["pending", tooMany(4), "paid"]
    const askAgainAt = Date.now() + 4000
    const read = vi.fn(() => {
      const next = answers.shift()!
      return next instanceof ServiceFailure ? Promise.reject(next) : Promise.resolve(next)
    })
    const done = pollUntil(read, (state) => state === "paid", { interval: 1000, backoff: 1 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(askAgainAt - Date.now() - 100)
    expect(read).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(100)
    expect(await done).toBe("paid")
    expect(read).toHaveBeenCalledTimes(3)
  })
})

const ticket = z.object({ id: z.number(), subject: z.string() })

function limitedTickets() {
  const base = memoryService(ticket, { rows: [{ id: 1, subject: "Printer" }] })
  const limits: number[] = []
  const calls = { list: 0, count: 0 }
  const limited =
    <Args extends unknown[], R>(kind: keyof typeof calls, call: (...args: Args) => Promise<R>) =>
    (...args: Args) => {
      calls[kind] += 1
      const wait = limits.shift()
      return wait === undefined ? call(...args) : Promise.reject(tooMany(wait))
    }
  const service: typeof base = {
    ...base,
    list: limited("list", (query, context) => base.list(query, context)),
    count: limited("count", () => Promise.resolve(3)),
  }
  const tickets = defineResource("limited-tickets", {
    one: "Ticket",
    other: "Tickets",
    service,
    title: (row) => row.subject,
    fields: {
      id: data(z.number()),
      subject: textField(),
    },
    refresh: { interval: 5000 },
  })
  return { tickets, limits, calls }
}

function layer(locale?: Locale) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const errors = defineErrors({ retry: { attempts: 0 } })
  const app = defineApp()
  return ({ children }: { children: ReactNode }) => (
    <DataLayer client={client} app={app} user={null} errors={errors} {...(locale === undefined ? {} : { locale })}>
      {children}
    </DataLayer>
  )
}

describe("refresh.interval", () => {
  test("a list poll answered 429 keeps its rows, waits for Retry-After, then polls at the interval", async () => {
    const { tickets, limits, calls } = limitedTickets()
    const { result } = renderHook(() => useResourceList(tickets), { wrapper: layer() })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.rows).toHaveLength(1)
    expect(calls.list).toBe(1)
    limits.push(12)
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(calls.list).toBe(2)
    expect(result.current.rows).toHaveLength(1)
    expect(result.current.error).toBeUndefined()
    await act(() => vi.advanceTimersByTimeAsync(11_000))
    expect(calls.list).toBe(2)
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(calls.list).toBe(3)
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(calls.list).toBe(4)
  })

  test("useResourceCount polls a count, keeps the last one through a 429 and resumes after its wait", async () => {
    const { tickets, limits, calls } = limitedTickets()
    const { result } = renderHook(() => useResourceCount(tickets, {}, { refresh: { interval: 5000 } }), {
      wrapper: layer(),
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.count).toBe(3)
    limits.push(8)
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(calls.count).toBe(2)
    expect(result.current).toMatchObject({ count: 3, error: undefined })
    await act(() => vi.advanceTimersByTimeAsync(7000))
    expect(calls.count).toBe(2)
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(calls.count).toBe(3)
  })
})

function countedTickets() {
  const service = memoryService(ticket, { rows: [{ id: 1, subject: "Printer" }] })
  const asked: { since: Date; filter: unknown }[] = []
  const answers: (() => Promise<number>)[] = []
  let lists = 0
  const tickets = defineResource("counted-tickets", {
    one: "Ticket",
    other: "Tickets",
    service: {
      ...service,
      list: (query, context) => {
        lists += 1
        return service.list(query, context)
      },
    },
    title: (row) => row.subject,
    fields: {
      id: data(z.number()),
      subject: textField(),
    },
    refresh: {
      newRowsCount: {
        key: "new-count",
        interval: 5000,
        count: ({ since, filter }) => {
          asked.push({ since, filter })
          return answers.shift()?.() ?? Promise.resolve(0)
        },
      },
    },
  })
  return { tickets, asked, answers, lists: () => lists }
}

describe("refresh.newRowsCount", () => {
  test("a plain label is the source language's: a translation goes before it, with the count", () => {
    const { tickets } = countedTickets()
    const source = { key: "new", count: () => Promise.resolve(0), label: "More tickets" }
    const labelIn = (locale: Locale) => {
      const { result } = renderHook(() => useNewRowsCount(tickets, ["page"], { source, filter: {} }), {
        wrapper: layer(locale),
      })
      return result.current.label(2)
    }
    const messages = { resources: { [tickets.key]: { newRows: "{count} tickets más" } } }
    expect(labelIn(defineLocale("en"))).toBe("More tickets")
    expect(labelIn(defineLocale("es", { messages }))).toBe("2 tickets más")
  })

  test("a count of its own polls since the list's read, keeps it through a 429 and starts over on show", async () => {
    const { tickets, asked, answers, lists } = countedTickets()
    const { result } = renderHook(() => useResourceList(tickets, { filter: { subject: "Printer" } }), {
      wrapper: layer(),
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    const readAt = Date.now()
    expect(result.current.rows).toHaveLength(1)
    expect(asked).toEqual([])
    expect(result.current.newRows).toBe(0)

    answers.push(
      () => Promise.resolve(2),
      () => Promise.reject(tooMany(8)),
      () => Promise.resolve(3),
    )
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(asked).toHaveLength(1)
    expect(asked[0]?.since.getTime()).toBe(readAt)
    expect(asked[0]?.filter).toEqual({ subject: "Printer" })
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(result.current.newRows).toBe(2)

    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(asked).toHaveLength(2)
    expect(result.current.newRows).toBe(2)
    await act(() => vi.advanceTimersByTimeAsync(7000))
    expect(asked).toHaveLength(2)
    await act(() => vi.advanceTimersByTimeAsync(1000))
    expect(asked).toHaveLength(3)
    await act(() => vi.advanceTimersByTimeAsync(10))
    expect(result.current.newRows).toBe(3)

    const listed = lists()
    act(() => {
      result.current.showNewRows()
    })
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(lists()).toBe(listed + 1)
    expect(result.current.newRows).toBe(0)
  })

  test("the count waits while the page is hidden", async () => {
    const { tickets, asked } = countedTickets()
    renderHook(() => useResourceList(tickets), { wrapper: layer() })
    await act(() => vi.advanceTimersByTimeAsync(0))
    focusManager.setFocused(false)
    try {
      await act(() => vi.advanceTimersByTimeAsync(15_000))
      expect(asked).toEqual([])
    } finally {
      focusManager.setFocused(undefined)
    }
    await act(() => vi.advanceTimersByTimeAsync(5000))
    expect(asked.length).toBeGreaterThan(0)
  })
})
