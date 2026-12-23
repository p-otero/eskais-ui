import { RelationDenied, RelationKind } from "../../core/constants.ts"
import { isNumber, isRecord, isString } from "../../core/guards.ts"
import { invalid } from "../field-issues.ts"
import type { AnyResource } from "../../resource/resource-types.ts"
import type { TypeRules } from "../field-rules.ts"
import { inputKeyOf, saidOf, type FieldSaid } from "../field-said.ts"
import type { Fields } from "../field.ts"

const missingResource = (key: string) => (): AnyResource => {
  throw new TypeError(`The relation "${key}" names no resource.`)
}

function nameForLoadedRecord(key: string, fields: Fields): string {
  const [, plain] = /^(.+?)(?:_ids?|Ids?)$/u.exec(key) ?? []
  return plain === undefined || plain in fields ? `${key}_record` : plain
}

const relation: NonNullable<TypeRules["relation"]> = (key, field, fields) => {
  const { multiple, load, show, denied = RelationDenied.showId, resource = missingResource(key) } = saidOf(field)
  return {
    name: load === true ? nameForLoadedRecord(key, fields) : key,
    kind: multiple === true ? RelationKind.manyToMany : RelationKind.belongsTo,
    key: inputKeyOf(key, field),
    from: key,
    target: resource,
    denied,
    ...(show === undefined ? {} : { show }),
    ...(load === true ? {} : { carried: true }),
  }
}

// Spec: a record held by `relationTo` has its `id` by type, and its resource may not be there yet.
const heldId = ({ carries, resource }: FieldSaid, held: Readonly<Record<string, unknown>>): unknown =>
  carries === undefined && resource !== undefined ? resource().idOf(held) : held.id

export const relationRules: TypeRules = {
  // Spec: a record the backend sends whole names its related record by its id.
  issues(field, value, path, stage) {
    const said = saidOf(field)
    const sent = stage === undefined && said.load !== true && isRecord(value) ? heldId(said, value) : value
    return isString(sent) || isNumber(sent) ? [] : invalid(path)
  },
  relation,
  related(key, field, fields) {
    const { name, kind, key: idKey, ...rest } = relation(key, field, fields)
    const shared = { ...rest, key: idKey }
    return [
      name,
      kind === RelationKind.manyToMany
        ? { ...shared, kind: RelationKind.manyToMany }
        : { ...shared, kind: RelationKind.belongsTo },
    ]
  },
}
