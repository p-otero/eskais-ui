import { restService } from "@eskais/app-sdk"

import type { Customer } from "./schemas"

export const customerService = restService<Customer, number>("/api/customers", { batch: true })
