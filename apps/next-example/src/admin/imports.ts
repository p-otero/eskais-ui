import { defineImport, ImportMode } from "@eskais/app-sdk"

import { customers } from "./resources"

/** Customers from a CSV or an Excel workbook, matched by e-mail so a second import updates them. */
export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Correo: "email", País: "countryId", Country: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
})
