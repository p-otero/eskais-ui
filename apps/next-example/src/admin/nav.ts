import { count, defineNav, msg, navItem } from "@eskais/app-sdk"
import { SettingsIcon } from "lucide-react"

import { countries, customers, orders, products } from "./resources"
import { OrderStatus } from "./schemas"

// Spec: no router here. The manifest loads on the server too (the catch-all page resolves its paths); the browser
// binds it to the Next.js router with `useRoutedNav`.
export const nav = defineNav({
  items: [
    {
      group: "operations",
      label: msg("nav.operations"),
      items: [
        navItem(customers, { shortcut: "g c", mobile: true }),
        navItem(orders, { shortcut: "g o", mobile: true, badge: count(orders, { status: [OrderStatus.pending] }) }),
      ],
    },
    { group: "reference", label: msg("nav.reference"), items: [navItem(countries), navItem(products)] },
    {
      group: "system",
      label: msg("nav.system"),
      items: [
        { id: "settings", label: msg("nav.settings"), icon: SettingsIcon, to: "/settings", can: "settings.read" },
      ],
    },
  ],
})
