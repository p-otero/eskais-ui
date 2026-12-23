import { RelationKind } from "../core/constants.ts"
import type { AnyResource } from "./resource-types.ts"

export const defined = new Set<AnyResource>()

/** Changing one of `resource`'s records refreshes their lists. */
export function dependentsOf(resource: { key: string }): { resource: AnyResource; relation: string }[] {
  const found: { resource: AnyResource; relation: string }[] = []
  for (const candidate of defined) {
    for (const [name, relation] of Object.entries(candidate.relations)) {
      if (relation.kind !== RelationKind.belongsTo && relation.kind !== RelationKind.manyToMany) continue
      if (relation.target().key === resource.key) found.push({ resource: candidate, relation: name })
    }
  }
  return found
}
