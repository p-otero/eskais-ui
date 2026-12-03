import { useState } from "react"

import { Field, FieldLabel } from "@/components/ui/field"
import { ResourceCombobox } from "@/components/ui/resource-combobox"

import { Backoffice, countries } from "./app-sdk-backoffice"

function CountryField() {
  const [countryId, setCountryId] = useState<number | null>(34)
  return (
    <Field className="w-full max-w-sm">
      <FieldLabel>Country</FieldLabel>
      <ResourceCombobox
        resource={countries}
        value={countryId}
        onValueChange={setCountryId}
        placeholder="Search countries"
      />
    </Field>
  )
}

export default function ResourceComboboxDemo() {
  return <Backoffice>{() => <CountryField />}</Backoffice>
}
