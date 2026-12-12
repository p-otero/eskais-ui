import { ServiceErrorKind } from "../core/constants.ts"
import { ServiceFailure, serviceError } from "../core/errors.ts"
import { isRecord, isString } from "../core/guards.ts"
import type { TenantOptions, TenantRecord } from "./tenant.ts"

type BetterAuthResult<Data> = { data: Data | null | undefined; error?: { message?: string | undefined } | null }

export type BetterAuthOrganization = {
  id: string
  name: string
  slug?: string | null
  logo?: string | null
  [key: string]: unknown
}

/** The organization plugin's client (`authClient.organization`), as far as tenants use it. */
export type BetterAuthOrganizationClientLike = {
  list(input?: {
    fetchOptions?: { signal?: AbortSignal }
  }): Promise<BetterAuthResult<readonly BetterAuthOrganization[]>>
  setActive(input: { organizationId: string | null }): Promise<BetterAuthResult<unknown>>
  create?(input: { name: string; slug: string }): Promise<BetterAuthResult<BetterAuthOrganization>>
}

function dataOf<Data>(result: BetterAuthResult<Data>): Data {
  if (result.error || result.data === null || result.data === undefined)
    throw new ServiceFailure(serviceError(ServiceErrorKind.server, result.error?.message ?? ""))
  return result.data
}

const slugOf = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-+|-+$/gu, "")

function recordOf(organization: BetterAuthOrganization): TenantRecord {
  const logo = organization.logo
  return { id: organization.id, name: organization.name, ...(isString(logo) && logo !== "" ? { logo } : {}) }
}

/**
 * The organization plugin as a tenant model: its organizations are the user's tenants, `setActive` switches and
 * `create` creates (with a slug from the name unless given). Spread it into `defineTenant` with the location, which
 * for the plugin's active organization is `TenantLocation.session`.
 */
export function betterAuthTenants(organization: BetterAuthOrganizationClientLike): {
  list: TenantOptions["list"]
  switch: NonNullable<TenantOptions["switch"]>
  create?: TenantOptions["create"]
} {
  const create = organization.create
  return {
    list: async ({ signal }) =>
      dataOf(await organization.list({ fetchOptions: { signal } }))
        .filter((entry) => isRecord(entry) && isString(entry.id))
        .map(recordOf),
    switch: async (id) => {
      dataOf(await organization.setActive({ organizationId: id }))
    },
    ...(create
      ? {
          create: async (input) =>
            recordOf(
              dataOf(await create.call(organization, { name: input.name, slug: input.slug ?? slugOf(input.name) })),
            ),
        }
      : {}),
  }
}
