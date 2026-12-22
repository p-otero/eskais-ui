import { defineAction, restErrors, ServiceFailure } from "@eskais/app-sdk"
import { useResource } from "@eskais/app-sdk/react"

import { text } from "@/components/ui/fields"
import { ActionForm } from "@/components/ui/resource-action-form"

import { Backoffice, customers } from "./app-sdk-backoffice"

const shortest = 10

const addNote = defineAction(customers, {
  id: "customers.addNote",
  label: "Add note",
  input: { note: text({ label: "Note", required: true }) },
  run: (_row, input) =>
    input.note.trim().length >= shortest
      ? Promise.resolve()
      : Promise.reject(
          new ServiceFailure(
            restErrors({
              status: 422,
              body: {
                code: "validation_failed",
                errors: [
                  {
                    field: "note",
                    code: "min_length",
                    message: `Write at least ${String(shortest)} characters.`,
                    params: { min: shortest },
                  },
                ],
              },
            }),
          ),
        ),
  success: "Note added.",
})

function CustomerNote() {
  const record = useResource(customers, 3)
  if (record.row === undefined) return null
  return <ActionForm action={addNote} on={record.row} defaults={{ note: "" }} className="w-full max-w-md" />
}

export default function ResourceActionFormDemo() {
  return <Backoffice path="/customers/3">{() => <CustomerNote />}</Backoffice>
}
