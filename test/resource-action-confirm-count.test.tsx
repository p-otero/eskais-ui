import en from "@eskais/app-sdk/locales/en.json"
import { defineBulkAction, defineLocale, memoryRouter, msg } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { QueryClient } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, test } from "vitest"
import { z } from "zod"

import { NavDialogs } from "@/components/ui/nav-dialogs"
import { ResourceActionButton } from "@/components/ui/resource-actions"

afterEach(cleanup)

const locale = defineLocale("en", {
  base: en,
  messages: { tickets: { closeTitle: "Close {count, plural, one {# ticket} other {# tickets}}?" } },
})

const ticket = z.object({ id: z.number() })

test("a bulk action's confirmation names how many rows it closes", async () => {
  const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 })
  const closeSelected = defineBulkAction(ticket, {
    id: "tickets.closeSelected",
    label: "Close selected",
    confirm: { title: msg("tickets.closeTitle"), confirmLabel: "Close" },
    batch: () => Promise.resolve(),
  })
  render(
    <DataLayer client={new QueryClient()} router={memoryRouter("/tickets")} locale={locale}>
      <ResourceActionButton action={closeSelected} on={[{ id: 1 }, { id: 2 }]} />
      <NavDialogs />
    </DataLayer>,
  )
  await user.click(screen.getByRole("button", { name: "Close selected" }))
  expect(await screen.findByRole("alertdialog", { name: "Close 2 tickets?" })).toBeTruthy()
})
