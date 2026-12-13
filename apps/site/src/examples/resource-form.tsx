import { ResourceFormMode } from "@eskais/app-sdk"

import { ResourceForm } from "@/components/ui/resource-form"

import { Backoffice, customers } from "./app-sdk-backoffice"

export default function ResourceFormDemo() {
  return (
    <Backoffice>
      {() => (
        <div className="flex flex-wrap items-start gap-section">
          <ResourceForm resource={customers} mode={ResourceFormMode.dialog} trigger="New customer" />
          <ResourceForm resource={customers} id={3} className="w-full max-w-md" />
        </div>
      )}
    </Backoffice>
  )
}
