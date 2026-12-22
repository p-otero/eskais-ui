import { useState } from "react"

import { PageCopilot } from "@/components/ui/page-copilot"
import { createProcessStorage } from "@/lib/process-storage"
import { newProcess } from "@/lib/recorded-process"

import { catalogExamples, proposeOnCatalog } from "./catalog-copilot"
import { goTo, Shop } from "./shop"

function PageCopilotDemo() {
  const [storage] = useState(() => createProcessStorage())
  return (
    <Shop>
      <PageCopilot
        propose={proposeOnCatalog}
        examples={catalogExamples}
        onNavigate={goTo}
        onSave={({ name, steps }) => storage.save(newProcess(steps, name))}
      />
    </Shop>
  )
}

export { PageCopilotDemo }
