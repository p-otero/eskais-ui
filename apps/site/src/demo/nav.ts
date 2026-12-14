import {
  count,
  defineNav,
  defineShortcuts,
  localPreferences,
  memoryRouter,
  msg,
  navItem,
  settingsItem,
} from "@eskais/app-sdk"
import { LayoutDashboardIcon, SettingsIcon } from "lucide-react"

import { countries } from "./countries"
import { customers } from "./customers"
import { Dashboard } from "./dashboard"
import { checkout } from "./live"
import { orders } from "./orders"
import { products } from "./products"
import { OrderStatus } from "./schemas"
import { CustomersList, OrdersList, ProductsList, SettingsScreen } from "./screens"
import { preferences } from "./settings"
import { dashboardPath } from "./url-state"

/**
 * Where the demo's paths live. A real app passes `historyRouter()`, TanStack Router or Next.js; inside a docs page
 * the paths stay in memory, and the demo's address bar shows them.
 */
export const router = memoryRouter("/dashboard")

export const nav = defineNav({
  router,
  preferences: localPreferences("eskais-demo"),
  items: [
    {
      group: "operations",
      label: msg("demo.nav.operations"),
      items: [
        {
          id: "dashboard",
          label: msg("demo.nav.dashboard"),
          icon: LayoutDashboardIcon,
          to: "/dashboard",
          match: (path) => path === "/" || path === "/dashboard",
          shortcut: "g d",
          screen: Dashboard,
        },
        navItem(orders, {
          shortcut: "g o",
          mobile: true,
          badge: count(orders, { status: [OrderStatus.pending] }),
          screens: { list: OrdersList },
        }),
        navItem(customers, { shortcut: "g c", mobile: true, screens: { list: CustomersList } }),
        navItem(products, { shortcut: "g p", mobile: true, screens: { list: ProductsList } }),
      ],
    },
    {
      group: "reference",
      label: msg("demo.nav.reference"),
      collapsible: true,
      items: [navItem(countries)],
    },
    {
      group: "system",
      label: msg("demo.nav.system"),
      items: [
        settingsItem(preferences, {
          id: "settings",
          icon: SettingsIcon,
          to: "/settings",
          shortcut: "g s",
          screen: SettingsScreen,
        }),
      ],
    },
  ],
  shortcuts: defineShortcuts([
    {
      id: "orders.new",
      keys: "n",
      label: msg("demo.shortcuts.newOrder"),
      group: msg("resources.orders.other"),
      run: ({ router: current }) => current?.navigate(orders.paths.create()),
    },
    {
      id: "orders.pending",
      keys: "g w",
      label: msg("demo.shortcuts.pending"),
      group: msg("resources.orders.other"),
      run: ({ router: current }) => current?.navigate(dashboardPath({ status: OrderStatus.pending })),
    },
    {
      id: "orders.checkout",
      keys: "shift+n",
      label: msg("demo.shortcuts.checkout"),
      group: msg("resources.orders.other"),
      run: () => void checkout(),
    },
  ]),
})
