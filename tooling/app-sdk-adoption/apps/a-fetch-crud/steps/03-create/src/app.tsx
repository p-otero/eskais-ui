import { defineErrors, ErrorMessage, historyRouter } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useState } from "react"

import { createDataClient } from "@/components/ui/server-data"

import { TicketsPage } from "./tickets-page"

const router = historyRouter()

export const errors = defineErrors({ messageSource: ErrorMessage.server })

export function App() {
  const [client] = useState(() => createDataClient())
  return (
    <DataLayer client={client} router={router} errors={errors}>
      <TicketsPage />
    </DataLayer>
  )
}
