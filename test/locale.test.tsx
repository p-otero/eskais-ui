import { act, render, screen } from "@testing-library/react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, expect, test } from "vitest"

import { RelativeTime } from "@/components/ui/relative-time"
import { StatDelta, StatValue } from "@/components/ui/stat"
import { pageLocale } from "@/lib/locale"
import { formatInstant } from "@/lib/time"

afterEach(() => {
  document.documentElement.removeAttribute("lang")
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

test("formatters follow <html lang> rather than the runtime's default, and follow it as it changes", async () => {
  document.documentElement.lang = "de-DE"
  render(
    <>
      <StatDelta value={0.125} data-testid="delta" />
      <StatValue value={1234.5} data-testid="value" />
    </>,
  )
  await settle()
  expect(screen.getByTestId("delta").textContent).toContain("12,5")
  expect(screen.getByTestId("value").textContent).toBe("1.234,5")

  await act(async () => {
    document.documentElement.lang = "en-US"
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(screen.getByTestId("delta").textContent).toContain("12.5%")
  expect(screen.getByTestId("value").textContent).toBe("1,234.5")
})

test("an explicit locale wins over the page's", async () => {
  document.documentElement.lang = "en-US"
  render(<StatDelta value={0.125} locale="fr-FR" data-testid="delta" />)
  await settle()
  expect(screen.getByTestId("delta").textContent).toContain("12,5")
})

test("RelativeTime reads the page's language", async () => {
  document.documentElement.lang = "es-ES"
  render(<RelativeTime value="2026-01-01T00:00:00Z" now="2026-01-01T00:05:00Z" />)
  await settle()
  expect(screen.getByText(/hace 5 minutos/)).toBeTruthy()
})

test("pageLocale is undefined without a lang", () => {
  expect(pageLocale()).toBeUndefined()
})

test("without a time zone, RelativeTime hydrates from UTC and ends in the reader's zone", async () => {
  const value = "2026-01-01T00:00:00Z"
  const previous = process.env.TZ
  process.env.TZ = "Asia/Tokyo"
  const inZone = (timeZone?: string) => formatInstant(value, { locale: "en-US", timeZone })
  const element = <RelativeTime value={value} now="2026-01-01T00:05:00Z" locale="en-US" />
  const container = document.createElement("div")
  document.body.append(container)
  container.innerHTML = renderToString(element)
  expect(container.querySelector("time")?.title).toBe(inZone("UTC"))
  const errors: unknown[] = []
  const root = await act(() => hydrateRoot(container, element, { onRecoverableError: (error) => errors.push(error) }))
  expect(inZone()).not.toBe(inZone("UTC"))
  expect(container.querySelector("time")?.title).toBe(inZone())
  expect(errors).toEqual([])
  act(() => root.unmount())
  container.remove()
  process.env.TZ = previous
})

test("an explicit time zone stays through hydration", () => {
  const value = "2026-01-01T00:00:00Z"
  render(<RelativeTime value={value} timeZone="Asia/Tokyo" locale="en-US" data-testid="time" />)
  expect(screen.getByTestId("time").title).toBe(formatInstant(value, { locale: "en-US", timeZone: "Asia/Tokyo" }))
})
