import { useState } from "react"

import { Button } from "@/components/ui/button"
import { PageCopilot } from "@/components/ui/page-copilot"
import { ResourceTable } from "@/components/ui/resource-table"
import type { CopilotAnswer, CopilotRequest, CopilotStep } from "@/lib/copilot-answer"

import { Backoffice, blockCustomer, customers } from "./app-sdk-backoffice"

const columns = ["name", { key: "email", editable: true }, "status"]

export const examples = ["Move every email on this page to example.org", "Block the first active customer"]

// A stand-in for the model, so the example needs no server: a real app calls its own route with the same page.
export function propose({ request, page }: CopilotRequest): CopilotAnswer {
  if (request.startsWith("Move every email")) {
    const emails = page.controls.filter(({ control, row }) => row !== undefined && control.startsWith("Email"))
    return {
      steps: emails.map(({ control, row, text }): CopilotStep => ({
        control,
        row,
        value: text.replace(/@.*$/, "@example.org"),
      })),
    }
  }
  if (request.startsWith("Block the first active")) {
    const active = page.rows.find(({ cells }) => cells.Status === "Active")
    if (!active) return { unsure: "No customer on this page is active." }
    return {
      steps: [
        { control: `Actions for ${active.row}`, item: "Block" },
        { control: "Block", in: "Block the customer?" },
      ],
    }
  }
  return { unsure: "This example only knows the requests it offers." }
}

export default function PageCopilotDemo() {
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
            Open the copilot
          </Button>
          <ResourceTable
            resource={customers}
            columns={columns}
            rowActions={[blockCustomer]}
            bulkActions={[blockCustomer]}
            pageSize={5}
            className="w-full"
          />
          {isOpen ? (
            <PageCopilot
              propose={propose}
              examples={examples}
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
