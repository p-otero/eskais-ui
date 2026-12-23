import type { AnyResource } from "./resource-types.ts"

const byKey = new Map<string, AnyResource>()

/** `defineResource` registers each resource it makes, so relations can name it by its `key`. */
export function registerResource(resource: AnyResource) {
  byKey.set(resource.key, resource)
}

export function resourceNamed(key: string): AnyResource {
  const found = byKey.get(key)
  if (!found) throw new Error(`No resource with the key "${key}" has been defined.`)
  return found
}
