import { createBackend } from "@eskais/app-sdk/next/server"

import { tenantModel } from "./tenant"

export const backendUrl = process.env.BACKEND_URL ?? "http://localhost:4010"

export const serverBackend = createBackend({ baseUrl: backendUrl })

/** The same tenants read on the server as the person, so pages check membership before anything loads. */
export const serverTenants = tenantModel(serverBackend)
