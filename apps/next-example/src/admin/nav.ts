import { count, defineNav, defineShortcuts, msg, navItem, settingsItem } from "@eskais/app-sdk"
import { LayoutDashboardIcon, SettingsIcon } from "lucide-react"

import { CustomersList, OrdersList, ProductsList } from "./list-screens"
import { preferences } from "./preferences"
import { countries, customers, orders, products, purchaseOrders } from "./resources"
import { OrderStatus } from "./schemas"

// Spec: no router here. The manifest loads on the server too (the catch-all page resolves its paths); the browser
// binds it to the Next.js router with `useRoutedNav`, and its shortcuts run under that router.
export const nav = defineNav({
  items: [
    {
      group: "operations",
      label: msg("nav.operations"),
      items: [
        navItem(customers, { shortcut: "g c", mobile: true, screens: { list: CustomersList } }),
        navItem(orders, {
          shortcut: "g o",
          mobile: true,
          badge: count(orders, { status: [OrderStatus.pending] }),
          screens: { list: OrdersList },
        }),
        navItem(purchaseOrders, { shortcut: "g p" }),
        { id: "dashboard", label: msg("nav.dashboard"), icon: LayoutDashboardIcon, to: "/dashboard", shortcut: "g d" },
      ],
    },
    {
      group: "reference",
      label: msg("nav.reference"),
      items: [navItem(countries), navItem(products, { screens: { list: ProductsList } })],
    },
    {
      group: "system",
      label: msg("nav.system"),
      items: [
        settingsItem(preferences, {
          id: "settings",
          label: msg("nav.settings"),
          icon: SettingsIcon,
          to: "/settings",
          can: "settings.read",
        }),
      ],
    },
  ],
  shortcuts: defineShortcuts([
    {
      id: "orders.new",
      keys: "n",
      label: msg("shortcuts.newOrder"),
      group: msg("shortcuts.orders"),
      run: ({ router }) => router?.navigate(orders.paths.create()),
    },
  ]),
})
