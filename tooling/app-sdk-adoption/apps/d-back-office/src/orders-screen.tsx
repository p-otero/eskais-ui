import { ResourcePage } from "@/components/ui/resource-page"

import { orders, orderWorkflow } from "./admin/resources"

const steps = orderWorkflow.all()

export function OrdersScreen() {
  return <ResourcePage resource={orders} rowActions={steps} bulkActions={steps} />
}
