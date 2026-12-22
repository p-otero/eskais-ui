import { DataLayer } from "@eskais/app-sdk/react"
import { useState } from "react"

import { createDataClient } from "@/components/ui/server-data"

import { InvoicesPage } from "./invoices-page"

export function App() {
  const [client] = useState(() => createDataClient({ retry: 1 }))
  return (
    <DataLayer client={client}>
      <InvoicesPage />
    </DataLayer>
  )
}
