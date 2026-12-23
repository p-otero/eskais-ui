import type { AnyService, ResourceService, ServiceWrite } from "../core/contracts.ts"
import type { Locale } from "../i18n/locale.ts"
import type { Resource } from "./resource-types.ts"

/**
 * What a resource's service can do, carried by type: `ListableResource` and `EditableResource` read it, so a block
 * that lists or writes doesn't compile over a resource whose service can't (`readOnlyService`, one without `list`). A
 * service with every write keeps them callable on `resource.service`; with some, check the resource first.
 */
export type ResourceServed<Service, Row, Id, F, Key extends string = string> = {
  readonly "~lists"?: Service extends { readonly unlisted: true } ? false : true
  readonly "~writes"?: Service extends {
    capabilities: unknown
    create?: undefined
    update?: undefined
    remove?: undefined
  }
    ? false
    : true
} & (Service extends Required<Pick<AnyService, ServiceWrite>>
  ? {
      readonly service: Required<Pick<ResourceService<Row, Id, F>, ServiceWrite>>
      in(locale: Locale | undefined): Resource<Row, Id, F, Key> & ResourceServed<Service, Row, Id, F, Key>
    }
  : unknown)

/** A resource whose service lists: `ResourceTable`, `ResourceList`, `ResourceBoard` take one. */
export type ListableResource<T, Id = string, F = Record<string, unknown>> = Resource<T, Id, F> & {
  readonly "~lists"?: true
}

/** A resource whose service creates, updates and removes: `ResourceForm` and `ResourceImport` take one. */
export type EditableResource<T, Id = string, F = Record<string, unknown>> = Resource<T, Id, F> & {
  readonly "~writes"?: true
}
