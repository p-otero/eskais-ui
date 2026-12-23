import { defineErrors, ErrorMessage } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useState } from "react"

import { createDataClient } from "@/components/ui/server-data"

import { InvoicesPage } from "./invoices-page"

export const errors = defineErrors({ messageSource: ErrorMessage.server })

export function App() {
  const [client] = useState(() => createDataClient({ retry: 1 }))
  return (
    <DataLayer client={client} errors={errors}>
      <InvoicesPage />
    </DataLayer>
  )
}
