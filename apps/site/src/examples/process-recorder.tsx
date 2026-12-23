import { useState } from "react"

import { Button } from "@/components/ui/button"
import { ProcessRecorder } from "@/components/ui/process-recorder"
import { ResourceTable } from "@/components/ui/resource-table"

import { Backoffice, blockCustomer, customers } from "./app-sdk-backoffice"

const columns = ["name", { key: "email", editable: true }, { key: "status", editable: true }]

export default function ProcessRecorderDemo() {
  const [isOpen, setIsOpen] = useState(false)
  return (
    <Backoffice>
      {() => (
        <div className="flex w-full flex-col items-start gap-group">
          <Button
            onClick={() => {
              setIsOpen(true)
            }}
          >
            Open the recorder
          </Button>
          <p className="text-body-sm text-muted-foreground">
            Record a change of status or an email on one customer, then run it on others.
          </p>
          <ResourceTable
            resource={customers}
            columns={columns}
            rowActions={[blockCustomer]}
            bulkActions={[blockCustomer]}
            pageSize={5}
            className="w-full"
          />
          {isOpen ? (
            <ProcessRecorder
              onClose={() => {
                setIsOpen(false)
              }}
            />
          ) : null}
        </div>
      )}
    </Backoffice>
  )
}
