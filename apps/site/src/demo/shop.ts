import { defineApp, MoneyUnits } from "@eskais/app-sdk"

import { countries } from "./countries"
import { customers } from "./customers"
import { orders, remindOrder } from "./orders"
import { Permission } from "./permissions"
import { products } from "./products"

/** The shop: its resources and actions, each deciding with the person's permissions. */
export const shop = defineApp({
  money: { currency: "EUR", units: MoneyUnits.major },
  resources: [orders, customers, products, countries],
  actions: [remindOrder],
  permissions: Permission,
})
