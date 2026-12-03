import { ResourcePage } from "@/components/ui/resource-page"

import { Backoffice, blockCustomer, customers } from "./app-sdk-backoffice"

export default function ResourcePageDemo() {
  return (
    <Backoffice>
      {() => (
        <div className="w-full">
          <ResourcePage
            resource={customers}
            rowActions={[blockCustomer]}
            bulkActions={[blockCustomer]}
            scopes={[
              { id: "all", label: "All", filter: {} },
              { id: "blocked", label: "Blocked", filter: { status: "blocked" }, count: true },
            ]}
          />
        </div>
      )}
    </Backoffice>
  )
}
