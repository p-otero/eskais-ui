import { defineImport, ImportMode } from "@eskais/app-sdk"

import { customers } from "./resources"

export const customerImport = defineImport(customers, {
  match: { "E-mail": "email", Correo: "email", País: "countryId", Country: "countryId" },
  mode: ImportMode.upsert,
  key: "email",
})
