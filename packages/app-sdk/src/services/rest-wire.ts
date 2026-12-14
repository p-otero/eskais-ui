import type { AnyService } from "../core/contracts.ts"
import type { RestFeedOptions } from "./rest-json.ts"
import type { RestServiceOptions } from "./rest-service.ts"

// oxlint-disable-next-line typescript/no-explicit-any -- Spec: the options of a service of any resource.
type AnyRestServiceOptions = RestServiceOptions<any, any, any, any>

/** How a service calls the backend: the base and options it was made with, which the OpenAPI contract describes. */
export type RestWire = {
  readonly base: string
  readonly options: AnyRestServiceOptions
  /** Spring Data's page; `slice` has no total. */
  readonly spring?: { readonly slice: boolean } | undefined
  /** The service's own calls: one spread into another whose `get` maps the rows answers a `request` unmapped. */
  readonly own?: AnyService | undefined
}

/** The same for a feed under one record: its revisions, its messages. */
export type RestFeedWire = {
  // oxlint-disable-next-line typescript/no-explicit-any -- Spec: the id of a record of any resource.
  readonly url: (id: any) => string
  readonly options: RestFeedOptions
}
