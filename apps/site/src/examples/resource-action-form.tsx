import { ActionTargetKind, defineAction, restErrors, ServiceFailure } from "@eskais/app-sdk"
import { useResource } from "@eskais/app-sdk/react"
import { z } from "zod"

import { ActionForm } from "@/components/ui/resource-action-form"

import { Backoffice, customers, type Customer } from "./app-sdk-backoffice"

const noteInput = z.object({ note: z.string().meta({ title: "Note" }) })

const shortest = 10

const addNote = defineAction<Customer, z.infer<typeof noteInput>>({
  id: "customers.addNote",
  label: "Add note",
  resource: customers,
  input: noteInput,
  run: (_target, input) =>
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
  return (
    <ActionForm
      action={addNote}
      target={{ kind: ActionTargetKind.row, row: record.row }}
      defaults={{ note: "" }}
      className="w-full max-w-md"
    />
  )
}

export default function ResourceActionFormDemo() {
  return <Backoffice path="/customers/3">{() => <CustomerNote />}</Backoffice>
}
