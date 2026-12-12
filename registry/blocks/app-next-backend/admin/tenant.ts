import { createBackendClient, defineTenant, TenantLocation, TenantTransport, type Backend } from "@eskais/app-sdk"
import { z } from "zod"

const memberships = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    role: z.string().optional(),
  }),
)

/** The person's tenants, from `GET /api/tenants`; pages live under `/t/<id>/…` and requests carry `X-Tenant-Id`. */
export function tenantModel(backend: Backend) {
  return defineTenant({
    location: { kind: TenantLocation.path },
    send: { transport: TenantTransport.header },
    list: async ({ signal }) => memberships.parse(await backend.get("/api/tenants", { signal })),
  })
}

export const tenants = tenantModel(createBackendClient())
