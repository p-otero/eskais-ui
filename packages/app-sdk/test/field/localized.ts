import { useLocalized, useResourceLayer } from "../../src/react/index.ts"
import { invoices } from "./cases.ts"

/** Compiles only while a resource read in the reader's language keeps what its definition typed. */
export function useWordsOfInvoices(): readonly (string | undefined)[] {
  const local = useLocalized(invoices)
  const { resource } = useResourceLayer(invoices)
  return [
    local.label(2),
    local.fieldLabel("total_minor"),
    resource.key satisfies "invoices",
    local.fields.total_minor.type,
  ]
}
