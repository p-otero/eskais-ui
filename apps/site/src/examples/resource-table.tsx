import { ResourceTable } from "@/components/ui/resource-table"

import { Backoffice, blockCustomer, customers } from "./app-sdk-backoffice"

const columns = [{ key: "name", editable: true }, { key: "email", editable: true }, "status", "createdAt"]

export default function ResourceTableDemo() {
  return (
    <Backoffice>
      {() => (
        <ResourceTable
          resource={customers}
          columns={columns}
          rowActions={[blockCustomer]}
          bulkActions={[blockCustomer]}
          className="w-full"
        />
      )}
    </Backoffice>
  )
}
