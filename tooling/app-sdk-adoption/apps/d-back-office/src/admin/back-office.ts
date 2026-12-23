import { defineApp, MoneyUnits } from "@eskais/app-sdk"

import { Permission } from "./permissions"
import { customers, orders, orderWorkflow } from "./resources"
import { me } from "./schemas"

const { approve, reject, submit } = orderWorkflow.actions

export const backOffice = defineApp({
  resources: [customers, orders],
  money: { currency: "EUR", units: MoneyUnits.major },
  actions: [submit, approve, reject],
  permissions: Permission,
  me: async () => me.parse(await (await fetch("/api/me")).json()),
})
