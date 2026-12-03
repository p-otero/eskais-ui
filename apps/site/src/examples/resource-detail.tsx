import { ResourceDetail } from "@/components/ui/resource-detail"

import { Backoffice, blockCustomer, customers } from "./app-sdk-backoffice"

export default function ResourceDetailDemo() {
  return (
    <Backoffice path="/customers/3">
      {() => (
        <ResourceDetail resource={customers} id={3} actions={[blockCustomer]} headingLevel={2} className="w-full" />
      )}
    </Backoffice>
  )
}
