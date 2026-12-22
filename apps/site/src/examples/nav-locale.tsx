import { defineApp, defineLocale } from "@eskais/app-sdk"
import en from "@eskais/app-sdk/locales/en.json"
import es from "@eskais/app-sdk/locales/es.json"
import { LocaleProvider, useFormat, useText } from "@eskais/app-sdk/react"

import { NavLocale } from "@/components/ui/nav-locale"

const { locales: appLocales } = defineApp({
  locales: [
    defineLocale("en", {
      base: en,
      messages: { orders: { due: "{count, plural, one {# order} other {# orders}} due" } },
    }),
    defineLocale("es", {
      base: es,
      messages: { orders: { due: "{count, plural, one {# pedido pendiente} other {# pedidos pendientes}}" } },
    }),
  ],
  localeChoice: { detect: false },
})

function Summary() {
  const t = useText()
  const fmt = useFormat()
  return (
    <p className="text-body text-muted-foreground">
      {t("orders.due", { count: 3 })} · {fmt.currency(1234.5, "EUR")}
    </p>
  )
}

export default function NavLocaleDemo() {
  return (
    <LocaleProvider locale="en" locales={appLocales}>
      <div className="flex flex-col items-start gap-items">
        <NavLocale />
        <Summary />
      </div>
    </LocaleProvider>
  )
}
