import { ResourcePage } from "@/components/ui/resource-page"

import { invoices, retryPayment } from "./billing/resources"

export function InvoicesScreen() {
  return <ResourcePage resource={invoices} rowActions={[retryPayment]} />
}
