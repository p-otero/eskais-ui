import { restService } from "@eskais/app-sdk"

import type { Customer } from "./schemas"

/** The customers' route handlers, for the resource and for the new-customer flow, which checks an email is free. */
export const customerService = restService<Customer, number>("/api/customers", { batch: true })
