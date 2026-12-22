import { useFormat, useLocalized, useResource, useText } from "@eskais/app-sdk/react"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { ResourceActionButton } from "@/components/ui/resource-actions"

import { plans, planValues } from "./billing/plans"
import { changePlan, currentSubscription, subscriptions } from "./billing/resources"

export function PlanScreen() {
  const t = useText()
  const format = useFormat()
  const { fieldLabel } = useLocalized(subscriptions)
  const { row } = useResource(subscriptions, currentSubscription)
  return (
    <section className="flex flex-col gap-group" aria-label={t("nav.plan")}>
      <h1 className="text-display-sm">{t("nav.plan")}</h1>
      {row && (
        <Card className="max-w-md">
          <CardHeader>
            <CardTitle>{planValues.label(row.plan)}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-items">
            <p>{format.currency(plans[row.plan].monthly, "EUR", { minorUnits: true })} / month</p>
            <p>
              {fieldLabel("renewsAt")}: {format.date(row.renewsAt)}
            </p>
            <p>
              {fieldLabel("cardLast4")}: •••• {row.cardLast4}
            </p>
            <ResourceActionButton action={changePlan} on={row} variant="outline" />
          </CardContent>
        </Card>
      )}
    </section>
  )
}
