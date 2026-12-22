import { defineAction, defineApp, memoryRouter, MoneyUnits } from "@eskais/app-sdk"
import { DataLayer } from "@eskais/app-sdk/react"
import { useState } from "react"

import { Field, FieldLabel } from "@/components/ui/field"
import { money } from "@/components/ui/fields"
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@/components/ui/number-input"
import { ActionForm } from "@/components/ui/resource-action-form"
import { createDataClient } from "@/components/ui/server-data"

const app = defineApp({ money: { currency: "EUR", units: MoneyUnits.minor } })
const client = createDataClient()
const router = memoryRouter("/")

const refundWith = (send: (cents: number) => void) =>
  defineAction({
    id: "number-limits.refund",
    label: "Refund",
    input: { amount: money({ label: "Amount", required: true, min: 1 }) },
    run: ({ amount }) => {
      send(amount)
      return Promise.resolve()
    },
  })

/** A form's amount in cents, and a bare box with buttons and a wheel, both with limits they never correct to. */
export function NumberLimitsCheck() {
  const [saved, setSaved] = useState<number>()
  const [share, setShare] = useState<number | null>(50)
  const [refund] = useState(() => refundWith(setSaved))
  return (
    <DataLayer app={app} client={client} router={router} locale="en">
      <div className="flex max-w-80 flex-col gap-group p-inset-surface">
        <ActionForm action={refund} />
        <output aria-label="Saved">{saved ?? "none"}</output>
        <Field>
          <FieldLabel>Share</FieldLabel>
          <NumberInput value={share} onValueChange={setShare} min={0} max={100} snap={false} clamp={false} wheel>
            <NumberInputGroup>
              <NumberInputDecrement aria-label="Less" />
              <NumberInputControl />
              <NumberInputIncrement aria-label="More" />
            </NumberInputGroup>
          </NumberInput>
        </Field>
        <output aria-label="Held">{share ?? "none"}</output>
      </div>
    </DataLayer>
  )
}
