import { defineApp, FeedbackPlace } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useState } from "react"

import { NavAppearanceProvider } from "@/components/ui/nav-appearance"
import { createDataClient } from "@/components/ui/server-data"

import { appearance } from "./appearance"
import { ProjectsPage } from "./projects-page"

const app = defineApp({ feedback: { error: { place: FeedbackPlace.page } } })

export function App() {
  const [client] = useState(() => createDataClient())
  return (
    <NavAppearanceProvider appearance={appearance}>
      <DataLayer client={client} app={app}>
        <ProjectsPage />
      </DataLayer>
    </NavAppearanceProvider>
  )
}
