import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { useState } from "react"

import { TicketsPage } from "./tickets-page"

export function App() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }))
  return (
    <QueryClientProvider client={client}>
      <TicketsPage />
    </QueryClientProvider>
  )
}
