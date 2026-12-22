import { useResourceCount, useText } from "@eskais/app-sdk/react"

import { Alert } from "@/components/ui/alert"

import { invoices } from "./billing/resources"
import { invoiceStatus } from "./billing/schemas"

const failed = { status: invoiceStatus.values.failed }

export function PaymentBanner() {
  const t = useText()
  const { count } = useResourceCount(invoices, failed)
  return count === undefined || count === 0 ? null : <Alert tone="destructive">{t("billing.failed")}</Alert>
}
