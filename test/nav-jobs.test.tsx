import es from "@eskais/app-sdk/locales/es.json"
import { defineJob, JobState, type JobStatus } from "@eskais/app-sdk/live"
import { defineLocale } from "@eskais/app-sdk"
import { memoryPreferences } from "@eskais/app-sdk/settings"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavJobs } from "@/components/ui/nav-jobs"
import { parseActionRefusal } from "@/lib/action-refusal"
import { queryToast } from "@/lib/test-utils"
import { ToastStack } from "@/components/ui/toast"
import { isOnPage } from "./agent-snapshot"

const agent = createAgent()

afterEach(cleanup)

const locale = defineLocale("es", {
  base: es,
  messages: { jobs: { "orders.export": "Exportar pedidos", report: "Informe mensual" } },
})

function Layer({ children }: { children: ReactNode }) {
  return (
    <DataLayer client={new QueryClient()} locale={locale}>
      {children}
      <ToastStack />
    </DataLayer>
  )
}

function serverJobs() {
  const steps = new Map<string, JobStatus[]>()
  const advance = (id: string, status: JobStatus) => steps.set(id, [status])
  const status = (id: string) => Promise.resolve(steps.get(id)?.[0] ?? { state: JobState.queued })
  const exportOrders = defineJob<void, unknown>({
    id: "orders.export",
    start: () => {
      steps.set("e-1", [{ state: JobState.running, progress: { done: 30, total: 120 } }])
      return Promise.resolve("e-1")
    },
    status,
    cancel: vi.fn((id: string) => {
      advance(id, { state: JobState.cancelled })
      return Promise.resolve()
    }),
    poll: { interval: 20, backoff: 1 },
    store: memoryPreferences(),
  })
  const report = defineJob({
    id: "report",
    start: () => {
      steps.set("r-1", [{ state: JobState.running }])
      return Promise.resolve("r-1")
    },
    status,
    poll: { interval: 20, backoff: 1 },
    store: memoryPreferences(),
  })
  return { exportOrders, report, jobs: [exportOrders, report], advance }
}

function refOf(component: string) {
  const entry = agent.snapshot().find((item) => item.component === component && !item.offPage)
  if (!entry) throw new Error(`No ${component} on the page.`)
  return entry.ref
}

describe("NavJobs", () => {
  test("shows each run's progress, cancels it, and toasts when one ends", async () => {
    const user = userEvent.setup()
    const server = serverJobs()
    render(
      <Layer>
        <NavJobs jobs={server.jobs} />
      </Layer>,
    )
    const trigger = screen.getByRole("button", { name: "Tareas en segundo plano" })
    await act(() => server.exportOrders.start())
    await act(() => server.report.start())
    await waitFor(() => expect(trigger.getAttribute("aria-label")).toBe("Tareas en segundo plano, 2 en curso"))
    await user.click(trigger)
    const popover = await screen.findByRole("dialog")
    const bar = await within(popover).findByRole("progressbar", { name: "Exportar pedidos" })
    await waitFor(() => expect(bar.getAttribute("aria-valuetext")).toBe("30 de 120"))
    expect(within(popover).queryByRole("button", { name: "Cancelar Informe mensual" })).toBeNull()
    await user.click(within(popover).getByRole("button", { name: "Cancelar Exportar pedidos" }))
    expect(server.exportOrders.getSnapshot().runs[0]?.status).toBe(JobState.cancelled)
    server.advance("r-1", { state: JobState.done, download: "/files/r-1.pdf" })
    await waitFor(() => expect(queryToast("Informe mensual ha terminado")).not.toBeNull())
    const download = await within(popover).findByRole("link", { name: "Descargar Informe mensual" })
    expect(download.getAttribute("href")).toBe("/files/r-1.pdf")
    vi.stubGlobal("fetch", () => Promise.resolve(new Response("Gone", { status: 404 })))
    await user.click(download)
    await waitFor(() => expect(queryToast("Algo ha fallado")).not.toBeNull())
    vi.unstubAllGlobals()
    await user.click(within(popover).getByRole("button", { name: "Descartar Informe mensual" }))
    expect(server.report.getSnapshot().runs).toEqual([])
  })

  test("agents see the runs, cancel one by its label, and learn why another can't be", async () => {
    const server = serverJobs()
    render(
      <Layer>
        <NavJobs jobs={server.jobs} />
      </Layer>,
    )
    await act(() => server.exportOrders.start())
    await act(() => server.report.start())
    const components = agent.snapshot().filter(isOnPage)
    for (const entry of components) expect(entry.label, `${entry.component} ${entry.ref} has no name`).toBeTruthy()
    const jobs = components.find((entry) => entry.component === "nav-jobs")
    expect(jobs?.label).toBe("Tareas en segundo plano")
    expect(jobs?.actions).toEqual(expect.arrayContaining(["cancel", "dismiss"]))
    const ref = refOf("nav-jobs")
    const refused = await agent.act({ steps: [{ ref, action: "cancel", args: ["Informe mensual"] }] })
    expect(parseActionRefusal(refused.error)).toMatchObject({ action: "cancel", kind: "unavailable" })
    expect(refused.error?.message).toContain("Esta tarea no se puede cancelar")
    const notYet = await agent.act({ steps: [{ ref, action: "dismiss", args: ["Exportar pedidos"] }] })
    expect(parseActionRefusal(notYet.error)).toMatchObject({ action: "dismiss", kind: "unavailable" })
    const cancelled = await agent.act({ steps: [{ ref, action: "cancel", args: ["Exportar pedidos"] }] })
    expect(cancelled.ok, cancelled.error?.message).toBe(true)
    expect(server.exportOrders.getSnapshot().runs[0]?.status).toBe(JobState.cancelled)
    const dismissed = await agent.act({ steps: [{ ref, action: "dismiss", args: ["Exportar pedidos"] }] })
    expect(dismissed.ok, dismissed.error?.message).toBe(true)
    expect(server.exportOrders.getSnapshot().runs).toEqual([])
  })
})
