import { defineImport } from "@eskais/app-sdk/files"

import { ResourceImport } from "@/components/ui/resource-import"

import { Backoffice, customers } from "./app-sdk-backoffice"

const customerImport = defineImport(customers, { match: { "E-mail": "email", Country: "countryId" } })

export default function ResourceImportDemo() {
  return <Backoffice>{() => <ResourceImport importer={customerImport} />}</Backoffice>
}
