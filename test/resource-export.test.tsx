import { defineExport, ExportFormat, type ExportJobInput } from "@eskais/app-sdk/files"
import { defineJob, JobState } from "@eskais/app-sdk/live"
import { memoryPreferences } from "@eskais/app-sdk/settings"
import { type Session } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createAgent } from "@ui-sdk/react/agent"
import type { ReactNode } from "react"
import { afterEach, describe, expect, test, vi } from "vitest"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceTable } from "@/components/ui/resource-table"
import { ToastStack } from "@/components/ui/toast"
import { queryToast } from "@/lib/test-utils"

import { backoffice, CustomerStatus } from "./fixtures/backoffice"
import { spanish } from "../packages/app-sdk/test/fixtures/locales"
import { isComponent } from "./agent-snapshot"

const agent = createAgent()

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function Layer({ children, session }: { children: ReactNode; session: Session }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return (
    <DataLayer client={client} user={session?.user} locale={spanish}>
      {children}
      <ToastStack />
      <NavDialogs />
    </DataLayer>
  )
}

function captureFiles() {
  const files: Blob[] = []
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: (file: Blob) => {
        files.push(file)
        return "blob:export"
      },
      revokeObjectURL: () => {},
    }),
  )
  return files
}

describe("ResourceTable with a defineExport", () => {
  test("the menu offers its formats and writes the view's rows as JSON", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = backoffice({ count: 4 })
    const files = captureFiles()
    const exporter = defineExport(office.customers, { formats: [ExportFormat.csv, ExportFormat.json] })
    render(
      <Layer session={office.session}>
        <ResourceTable resource={office.customers} exporter={exporter} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Exportar" }))
    await user.click(await screen.findByRole("menuitem", { name: "Exportar JSON" }))
    await waitFor(() => expect(files).toHaveLength(1))
    const rows: unknown = JSON.parse(await files[0]!.text())
    expect(rows).toHaveLength(4)
    expect(rows).toEqual(
      expect.arrayContaining(office.customerService.rows().map((row) => expect.objectContaining({ name: row.name }))),
    )
  })

  test("a large export starts its job and says so", async () => {
    const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
    const office = backoffice({ count: 6 })
    const job = defineJob<ExportJobInput<Record<string, unknown>>, unknown>({
      id: "customers.export",
      start: () => Promise.resolve("j-1"),
      status: () => Promise.resolve({ state: JobState.running }),
      store: memoryPreferences(),
    })
    const exporter = defineExport(office.customers, { formats: [ExportFormat.csv], background: { job, over: 3 } })
    render(
      <Layer session={office.session}>
        <ResourceTable resource={office.customers} exporter={exporter} />
      </Layer>,
    )
    await user.click(await screen.findByRole("button", { name: "Exportar CSV" }))
    await waitFor(() => expect(queryToast("Exportación iniciada")).not.toBeNull())
    expect(job.getSnapshot().runs).toHaveLength(1)
    job.dismiss(job.getSnapshot().runs[0]!.key)
  })

  test("an agent's export writes the filter it asks for, and an unknown format fails its step", async () => {
    const office = backoffice({ count: 8 })
    const files = captureFiles()
    render(
      <Layer session={office.session}>
        <ResourceTable resource={office.customers} />
      </Layer>,
    )
    await screen.findByRole("table")
    const ref = agent.snapshot().find(isComponent("resource"))?.ref
    if (ref === undefined) throw new Error("No resource group.")
    const step = await agent.act({
      steps: [{ ref, action: "export", args: [{ filter: { status: CustomerStatus.blocked }, columns: ["name"] }] }],
    })
    expect(step.ok, step.error?.message).toBe(true)
    await waitFor(() => expect(files).toHaveLength(1))
    const blocked = office.customerService.rows().filter((row) => row.status === CustomerStatus.blocked)
    const lines = (await files[0]!.text()).split("\r\n")
    expect(lines.slice(1).toSorted()).toEqual(blocked.map((row) => row.name).toSorted())
    const refused = await agent.act({ steps: [{ ref, action: "export", args: [{ format: "pdf" }] }] })
    expect(refused.ok).toBe(false)
    expect(refused.error?.message).toContain("no hay ningún formato «pdf»")
  })
})
