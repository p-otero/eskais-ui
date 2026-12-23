"use client"

import { dataLabelsOf, viewLabelsOf } from "@eskais/app-sdk"
import { useLabels } from "@eskais/app-sdk/react"
import type { StandardSchemaV1 } from "@standard-schema/spec"
import type { ReactNode } from "react"

import { FormField } from "@/components/ui/form"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"

type ViewNameValues = { name: string }

type ViewNameDialogProps = {
  title: string
  /** The name it starts with; empty by default. */
  name?: string
  trigger?: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  returnFocus?: () => HTMLElement | null
  onSave: (name: string) => Promise<unknown>
}

function nameSchema(message: string): StandardSchemaV1<ViewNameValues> {
  return {
    "~standard": {
      version: 1,
      vendor: "resource-saved-views",
      validate(value) {
        const name = typeof value === "object" && value !== null && "name" in value ? String(value.name).trim() : ""
        return name === "" ? { issues: [{ message, path: ["name"] }] } : { value: { name } }
      },
    },
  }
}

/** Names a saved view: a new one, or one it renames. */
function ViewNameDialog({ title, name = "", trigger, open, onOpenChange, returnFocus, onSave }: ViewNameDialogProps) {
  const labels = useLabels(dataLabelsOf)
  const viewLabels = useLabels(viewLabelsOf)
  return (
    <FormDialog
      messages={labels.issues}
      schema={nameSchema(viewLabels.viewName)}
      defaultValues={{ name }}
      title={title}
      trigger={trigger}
      triggerVariant="ghost"
      open={open}
      onOpenChange={onOpenChange}
      returnFocus={returnFocus}
      labels={{ submit: labels.save, cancel: labels.cancel }}
      onSubmit={async (values) => {
        await onSave(values.name)
      }}
    >
      <FormField name="name" label={viewLabels.viewName}>
        <Input autoComplete="off" />
      </FormField>
    </FormDialog>
  )
}

export { ViewNameDialog }
export type { ViewNameDialogProps }
