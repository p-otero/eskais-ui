import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useState } from "react"

import { InvoicesPage } from "./invoices-page"

export function App() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }))
  return (
    <QueryClientProvider client={client}>
      <InvoicesPage />
    </QueryClientProvider>
  )
}
