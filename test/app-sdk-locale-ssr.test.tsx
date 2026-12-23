import { checkAction } from "@eskais/app-sdk/blocks"
import {
  TargetKind,
  DecisionKind,
  defineAction,
  defineErrors,
  defineLocale,
  defineApp,
  defineResource,
  memoryService,
  msg,
  serviceError,
  ServiceErrorKind,
  type AnyApp,
} from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { DataLayer, useLocale, useLocalized } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act } from "@testing-library/react"
import { Suspense, use } from "react"
import { createRoot, hydrateRoot } from "react-dom/client"
import { renderToReadableStream, renderToString } from "react-dom/server"
import { afterEach, describe, expect, test, vi } from "vitest"
import { z } from "zod"

import { NavLocale } from "@/components/ui/nav-locale"
import { ResourceActionButton } from "@/components/ui/resource-actions"
import { data as dataField, text } from "@/components/ui/fields"

const line = z.object({ id: z.number(), sku: z.string() })
const words = (code: string, ship: string, title: string, refused: string) =>
  defineLocale(code, {
    base: code === "es" ? es : en,
    messages: { resources: { lines: { one: title, other: `${title}s` } }, shipping: { ship, refused } },
  })
const english = words("en", "Ship", "Line", "Only open lines ship.")
const spanish = words("es", "Enviar", "Línea", "Solo se envían las líneas abiertas.")

const lines = defineResource("lines", {
  one: "Line",
  other: "Lines",
  service: memoryService(line, { rows: [{ id: 1, sku: "A-1" }] }),
  title: (row) => row.sku,
  fields: {
    id: dataField(z.number()),
    sku: text(),
  },
})
const ship = defineAction({
  id: "lines.ship",
  label: msg("shipping.ship"),
  can: () => ({ allowed: false, reason: msg("shipping.refused") }),
  run: () => Promise.resolve(),
})
const errors = defineErrors()
const offline = errors.classify(serviceError(ServiceErrorKind.network, "fetch failed"))

/** A definition's label, a refusal, a resource's name and an error, worded through the hooks' locale. */
function Words() {
  const { locale } = useLocale()
  const action = useLocalized(ship)
  const resource = useLocalized(lines)
  const refusal = checkAction(action, { kind: TargetKind.none })
  return (
    <p data-testid="words">
      {action.label} · {resource.label(1)} · {refusal.kind === DecisionKind.allowed ? "" : refusal.reason} ·{" "}
      {errors.text(offline, locale)}
    </p>
  )
}

function Later({ wait }: { wait: Promise<void> }) {
  use(wait)
  return <Words />
}

function Screen({ app, code }: { app: AnyApp; code?: string }) {
  return (
    <DataLayer client={new QueryClient()} app={app} {...(code === undefined ? {} : { locale: code })}>
      <Words />
      <ResourceActionButton action={ship} />
      <NavLocale />
    </DataLayer>
  )
}

const appOf = () =>
  defineApp({ locales: [english, spanish], localeChoice: { persist: { cookie: "lang" }, detect: false } })

function onServer<R>(render: () => R): R {
  vi.stubGlobal("document", undefined)
  try {
    return render()
  } finally {
    vi.unstubAllGlobals()
  }
}

const spanishWords = `Enviar · Línea · Solo se envían las líneas abiertas. · ${es.errors.network}`
const englishWords = `Ship · Line · Only open lines ship. · ${en.errors.network}`

afterEach(() => {
  document.cookie = "lang=; Max-Age=0; Path=/"
  document.body.innerHTML = ""
})

describe("a client component rendered on the server", () => {
  test("words in the request's language, and the browser hydrates to the same text", async () => {
    const app = appOf()
    const html = onServer(() => renderToString(<Screen app={app} code="es" />))
    const server = document.createElement("div")
    server.innerHTML = html
    expect(server.querySelector("[data-testid=words]")?.textContent).toBe(spanishWords)

    document.cookie = "lang=en; Path=/"
    const container = document.createElement("div")
    container.innerHTML = html
    document.body.append(container)
    const recoverable: unknown[] = []
    const root = await act(() =>
      hydrateRoot(container, <Screen app={app} code="es" />, {
        onRecoverableError: (error) => recoverable.push(error),
      }),
    )
    expect(recoverable).toEqual([])
    expect(container.querySelector("[data-testid=words]")?.textContent).toBe(spanishWords)

    const fresh = document.createElement("div")
    document.body.append(fresh)
    const client = createRoot(fresh)
    await act(() => client.render(<Screen app={app} code="es" />))
    expect(fresh.textContent).toBe(container.textContent)
    act(() => {
      root.unmount()
      client.unmount()
    })
  })

  test("without the server's code, the browser hydrates the default it rendered, then takes the saved choice", async () => {
    const app = appOf()
    const html = onServer(() => renderToString(<Screen app={app} />))
    document.cookie = "lang=es; Path=/"
    const container = document.createElement("div")
    container.innerHTML = html
    document.body.append(container)
    expect(container.querySelector("[data-testid=words]")?.textContent).toBe(englishWords)
    const recoverable: unknown[] = []
    const root = await act(() =>
      hydrateRoot(container, <Screen app={app} />, { onRecoverableError: (error) => recoverable.push(error) }),
    )
    expect(recoverable).toEqual([])
    expect(container.querySelector("[role=combobox]")?.textContent).toContain("Español")
    act(() => root.unmount())
  })

  test("requests rendering side by side each keep their language across a suspense boundary", async () => {
    const app = appOf()
    const waits = { es: Promise.withResolvers<void>(), en: Promise.withResolvers<void>() }
    const page = (code: keyof typeof waits) => (
      <DataLayer client={new QueryClient()} app={app} locale={code}>
        <Suspense fallback={null}>
          <Later wait={waits[code].promise} />
        </Suspense>
      </DataLayer>
    )
    const [spanishStream, englishStream] = await onServer(() =>
      Promise.all([renderToReadableStream(page("es")), renderToReadableStream(page("en"))]),
    )
    vi.stubGlobal("document", undefined)
    const html = Promise.all([new Response(spanishStream).text(), new Response(englishStream).text()])
    waits.en.resolve()
    await Promise.resolve()
    waits.es.resolve()
    const pages = await html.finally(() => vi.unstubAllGlobals())
    const [spanishText, englishText] = pages.map((markup) => {
      const box = document.createElement("div")
      box.innerHTML = markup
      return box.querySelector("[data-testid=words]")?.textContent
    })
    expect(spanishText).toBe(spanishWords)
    expect(englishText).toBe(englishWords)
  })
})
