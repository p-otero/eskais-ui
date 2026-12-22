"use client"

import { MousePointerClickIcon } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { usePageGuideLabels } from "@/components/ui/page-guide-labels"
import { PageStepInput } from "@/components/ui/page-step-input"
import { isBlank, StepKind, StepValueKind, type PageStep, type Reading, type SetStep } from "@/lib/page-step"
import { shortLabel } from "@/lib/page-step-words"

type PageGuideDoItProps = {
  step: PageStep
  isWorking: boolean
  /** Its control is on the page, ready to use. */
  isReady: boolean
  onDo: (value?: Reading) => void
}

type AskValueProps = { step: SetStep; isWorking: boolean; onDo: (value: Reading) => void }

function AskValue({ step, isWorking, onDo }: AskValueProps) {
  const labels = usePageGuideLabels()
  const [value, setValue] = useState<Reading>()
  const isEmpty = isBlank(value?.value)
  return (
    <form
      className="flex w-full items-center gap-items"
      onSubmit={(event) => {
        event.preventDefault()
        if (value && !isEmpty) onDo(value)
      }}
    >
      <div className="min-w-0 flex-1">
        <PageStepInput
          label={labels.whatToWrite(shortLabel(step.target))}
          value={value}
          options={step.options}
          component={step.target.component}
          secret={step.value.secret === true}
          onValueChange={setValue}
        />
      </div>
      <Button type="submit" size="sm" disabled={isEmpty} loading={isWorking}>
        {labels.write}
      </Button>
    </form>
  )
}

/** Does the step for the person. A blank one asks first what to write, right there. */
function PageGuideDoIt({ step, isWorking, isReady, onDo }: PageGuideDoItProps) {
  const labels = usePageGuideLabels()
  const [asking, setAsking] = useState<string | null>(null)
  const isAsked =
    step.kind === StepKind.set && step.value.kind === StepValueKind.variable && step.value.example === undefined
  if (isAsked && asking === step.id) return <AskValue key={step.id} step={step} isWorking={isWorking} onDo={onDo} />
  return (
    <Button
      variant="secondary"
      size="sm"
      shortcut="alt+h"
      shortcutHint={false}
      disabled={!isReady}
      loading={isWorking}
      onClick={() => {
        if (isAsked) setAsking(step.id)
        else onDo()
      }}
    >
      <MousePointerClickIcon />
      {labels.doIt}
    </Button>
  )
}

export { PageGuideDoIt }
