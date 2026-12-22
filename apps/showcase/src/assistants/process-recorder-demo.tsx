import { useState } from "react"

import { PageGuide } from "@/components/ui/page-guide"
import { ProcessRecorder } from "@/components/ui/process-recorder"
import { guideFromProcess, type Guide } from "@/lib/guide"

import { goTo, Shop } from "./shop"

function ProcessRecorderDemo() {
  const [guide, setGuide] = useState<Guide | null>(null)
  return (
    <Shop>
      {guide ? (
        <PageGuide
          guides={[guide]}
          active={guide.id}
          onNavigate={goTo}
          onActiveChange={() => {
            setGuide(null)
          }}
        />
      ) : (
        <ProcessRecorder
          onNavigate={goTo}
          onGuide={(process) => {
            setGuide(guideFromProcess(process))
          }}
        />
      )}
    </Shop>
  )
}

export { ProcessRecorderDemo }
