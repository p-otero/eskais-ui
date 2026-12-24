import { ResourceFormMode } from "@eskais/app-sdk"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { PageGuide } from "@/components/ui/page-guide"
import { ResourceForm } from "@/components/ui/resource-form"
import { ResourceTable } from "@/components/ui/resource-table"
import { defineGuide, fill, press, put } from "@/lib/guide"

import { Backoffice, customers } from "./app-sdk-backoffice"

const form = { in: "New customer" }

export const addCustomer = defineGuide({
  id: "add-customer",
  title: "Add a customer",
  steps: [
    press("New customer", { say: "Every customer starts here." }),
    fill("Name", { ...form, say: "As it should read on the invoice.", example: "Ada Lovelace" }),
    fill("Email", { ...form, say: "Order updates go to this address.", example: "ada@example.com" }),
    put("Country", 34, { ...form, text: "Spain", say: "It sets the tax and the currency." }),
    put("Status", "active", { ...form, text: "Active" }),
    press("Create customer", { ...form, saves: true }),
  ],
})

export default function PageGuideDemo() {
  const [guide, setGuide] = useState<string | null>(null)
  const [isAdding, setIsAdding] = useState(false)
  return (
    <Backoffice>
      {() => (
        <div className="flex w-full flex-col items-start gap-group">
          <div className="flex flex-wrap gap-items">
            <Button
              onClick={() => {
                setGuide(addCustomer.id)
              }}
            >
              Start the guide
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setIsAdding(true)
              }}
            >
              New customer
            </Button>
          </div>
          <ResourceTable resource={customers} pageSize={5} edit={false} className="w-full" />
          <ResourceForm
            resource={customers}
            mode={ResourceFormMode.dialog}
            draft={false}
            open={isAdding}
            onOpenChange={setIsAdding}
            onSaved={() => {
              setIsAdding(false)
            }}
          />
          <PageGuide guides={[addCustomer]} list={false} active={guide} onActiveChange={setGuide} />
        </div>
      )}
    </Backoffice>
  )
}
