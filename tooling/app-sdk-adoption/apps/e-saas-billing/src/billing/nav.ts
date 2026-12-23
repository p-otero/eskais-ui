import { count, defineNav, historyRouter, msg, navItem } from "@eskais/app-sdk"
import { CreditCardIcon, GaugeIcon, UsersIcon } from "lucide-react"

import { InvoicesScreen } from "../invoices-screen"
import { MembersScreen } from "../members-screen"
import { PlanScreen } from "../plan-screen"
import { UsageScreen } from "../usage-screen"
import { invoices, members } from "./resources"
import { invoiceStatus } from "./schemas"

export const router = historyRouter()

export const nav = defineNav({
  router,
  items: [
    { id: "plan", label: msg("nav.plan"), icon: CreditCardIcon, to: "/plan", screen: PlanScreen },
    { id: "usage", label: msg("nav.usage"), icon: GaugeIcon, to: "/usage", screen: UsageScreen },
    navItem(members, { icon: UsersIcon, screen: MembersScreen }),
    navItem(invoices, {
      screen: InvoicesScreen,
      badge: count(invoices, { status: invoiceStatus.values.failed }),
    }),
  ],
})
