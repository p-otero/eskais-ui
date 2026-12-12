import { ColumnKind, type ColumnDef } from "@eskais/app-sdk"

import { ResourceTable } from "@/components/ui/resource-table"

import { Backoffice, blockCustomer, customers, type Customer } from "./app-sdk-backoffice"

const columns: ColumnDef<Customer>[] = [
  { key: "name", sortable: true, editable: true },
  { key: "email", editable: true },
  { key: "status", as: ColumnKind.status, tones: { active: "success", blocked: "destructive" } },
  { key: "createdAt", label: "Created", as: ColumnKind.relativeTime, sortable: true },
]

export default function ResourceTableDemo() {
  return (
    <Backoffice>
      {() => <ResourceTable resource={customers} columns={columns} actions={[blockCustomer]} className="w-full" />}
    </Backoffice>
  )
}
