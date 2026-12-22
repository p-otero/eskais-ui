import { Field, FieldLabel } from "@/components/ui/field"
import { ResourceCombobox } from "@/components/ui/resource-combobox"

import { Backoffice, countries } from "./app-sdk-backoffice"

function CountryField() {
  return (
    <Field className="w-full max-w-sm">
      <FieldLabel>Country</FieldLabel>
      <ResourceCombobox resource={countries} name="countryId" defaultValue={34} placeholder="Search countries" />
    </Field>
  )
}

export default function ResourceComboboxDemo() {
  return <Backoffice>{() => <CountryField />}</Backoffice>
}
