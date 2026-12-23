import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ControlMarkLook, ControlMarks } from "@/components/ui/control-mark"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PageAssistant, PageAssistantPanel } from "@/components/ui/page-assistant"
import { StepComponent } from "@/lib/page-step"

const missing = ["Tax number", "Billing email"].map((label) => ({ component: StepComponent.field, label }))

export default function PageAssistantDemo() {
  const [isOpen, setIsOpen] = useState(false)
  const close = () => {
    setIsOpen(false)
  }
  return (
    <div className="flex w-full max-w-sm flex-col gap-items">
      {["Company", "Tax number", "Billing email"].map((label) => (
        <Field key={label}>
          <FieldLabel>{label}</FieldLabel>
          <Input />
        </Field>
      ))}
      <Button
        onClick={() => {
          setIsOpen(true)
        }}
      >
        What is missing?
      </Button>
      {isOpen ? (
        <PageAssistant>
          <ControlMarks targets={missing} look={ControlMarkLook.pointed} />
          <PageAssistantPanel
            label="Missing details"
            title="2 details left"
            footer={<Button onClick={close}>Done</Button>}
          >
            <p className="text-body-sm">The invoice needs the tax number and an email to send it to.</p>
          </PageAssistantPanel>
        </PageAssistant>
      ) : null}
    </div>
  )
}
