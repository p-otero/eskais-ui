import { defineLocale } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"

export const locale = defineLocale("en", {
  base: en,
  messages: {
    nav: { approvals: "Approvals" },
    orders: {
      needsManager: "Orders over €1,000 need a manager.",
      alreadyApproved: "You already approved this order; it needs another manager.",
      overdue: "Overdue",
    },
  },
})
