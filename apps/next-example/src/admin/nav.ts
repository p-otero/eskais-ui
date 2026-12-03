import { count, defineNav, navItem } from "@eskais/app-sdk"
import { SettingsIcon } from "lucide-react"

import { countries, customers, orders } from "./resources"
import { OrderStatus } from "./schemas"

// Spec: no router here. The manifest loads on the server too (the catch-all page resolves its paths); the browser
// binds it to the Next.js router with `useRoutedNav`.
export const nav = defineNav({
  items: [
    {
      group: "operations",
      label: "Operación",
      items: [
        navItem(customers, { shortcut: "g c", mobile: true }),
        navItem(orders, { shortcut: "g o", mobile: true, badge: count(orders, { status: [OrderStatus.pending] }) }),
      ],
    },
    { group: "reference", label: "Datos maestros", items: [navItem(countries)] },
    {
      group: "system",
      label: "Sistema",
      items: [{ id: "settings", label: "Ajustes", icon: SettingsIcon, to: "/settings", can: "settings.read" }],
    },
  ],
})
