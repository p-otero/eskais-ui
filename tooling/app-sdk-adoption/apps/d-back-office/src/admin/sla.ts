import { approvalSla } from "./permissions"
import { orderStatus, type Order } from "./schemas"

export const overdue = (order: Order, now = Date.now()) =>
  order.status === orderStatus.values.submitted && now - Date.parse(order.submittedAt) > approvalSla
