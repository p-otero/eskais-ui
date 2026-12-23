import { count, defineNav, defineShortcuts, msg, navItem } from "@eskais/app-sdk"
import { settingsItem } from "@eskais/app-sdk/settings"
import { LayoutDashboardIcon, SettingsIcon } from "lucide-react"

import { CustomersList, OrdersList, ProductsList } from "./list-screens"
import { adminOnly, Permission } from "./permissions"
import { preferences } from "./preferences"
import { purchaseOrders } from "./purchase-orders"
import { countries, customers, orders, products } from "./resources"
import { orderStatus } from "./schemas"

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
          badge: count(orders, { status: [orderStatus.values.pending] }),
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
          can: ({ has }) => has(Permission.settingsManage) || adminOnly,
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
