import { defineLocale } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"

export const locale = defineLocale("en", {
  base: en,
  messages: {
    nav: { plan: "Plan", usage: "Usage" },
    usage: {
      seats: "Seats",
      projects: "Projects",
      full: "Your plan has no seats left. Change the plan to invite more people.",
    },
    billing: { failed: "Your last payment failed. Retry it from Billing." },
  },
})
