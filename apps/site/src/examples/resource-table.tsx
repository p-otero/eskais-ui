import { ResourceTable } from "@/components/ui/resource-table"

import { Backoffice, blockCustomer, customers } from "./app-sdk-backoffice"

export default function ResourceTableDemo() {
  return (
    <Backoffice>{() => <ResourceTable resource={customers} actions={[blockCustomer]} className="w-full" />}</Backoffice>
  )
}
