import { count, defineNav, historyRouter, msg, navItem } from "@eskais/app-sdk"
import { CheckCheckIcon } from "lucide-react"

import { ApprovalsScreen } from "../approvals-screen"
import { OrdersScreen } from "../orders-screen"
import { customers, orders } from "./resources"
import { orderStatus } from "./schemas"

export const router = historyRouter()

export const nav = defineNav({
  router,
  items: [
    navItem(orders, { screen: OrdersScreen }),
    navItem(customers),
    {
      id: "approvals",
      label: msg("nav.approvals"),
      icon: CheckCheckIcon,
      to: "/approvals",
      badge: count(orders, { status: orderStatus.values.submitted }),
      screen: ApprovalsScreen,
    },
  ],
})
