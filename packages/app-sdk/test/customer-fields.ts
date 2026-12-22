import { z } from "zod"

import { choiceField, data, datetimeField, defineValues, numberField, textField, TextFormat } from "../src/index.ts"

export const customerStatus = defineValues({ active: "Active", blocked: "Blocked" })

/** Every field of the fixtures' `customer`, for a resource of its own whose test is about something else. */
export const customerFields = {
  id: data(z.number()),
  name: textField({ label: "Nombre", required: true, maxLength: 120 }),
  email: textField({ required: true, format: TextFormat.email }),
  countryId: numberField({ required: true }),
  status: choiceField(customerStatus, { required: true }),
  notes: textField({ format: TextFormat.multiline, maxLength: 2000 }),
  createdAt: datetimeField({ required: true }),
  updatedAt: datetimeField({ required: true }),
}
