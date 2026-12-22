import type { StandardSchema } from "../resource/standard-schema.ts"
import type { FieldType } from "./field-constants.ts"
import type { ComputedKey } from "./field-types.ts"

type WithoutId<K extends string> = K extends
  | `${infer Name}_ids`
  | `${infer Name}_id`
  | `${infer Name}Ids`
  | `${infer Name}Id`
  ? Name
  : never

/** Where a relation's record is in the row: its own key, or for one that's loaded, its key without the `Id`. */
export type RelatedKey<K extends string, F, Fs> = F extends { readonly options: { readonly load: true } }
  ? [WithoutId<K>] extends [never]
    ? `${K}_record`
    : WithoutId<K> extends "" | keyof Fs
      ? `${K}_record`
      : WithoutId<K>
  : K

type KeyIn<T, Deep extends 0[]> = Deep["length"] extends 3
  ? never
  : {
      [K in keyof T & string]:
        | K
        | (NonNullable<T[K]> extends Readonly<Record<string, unknown>>
            ? `${K}.${KeyIn<NonNullable<T[K]>, [...Deep, 0]>}`
            : never)
    }[keyof T & string]

/** The paths of what a row carries of a related record, from the type of its schema. */
export type CarriedPath<T> = KeyIn<T, []>

type PathThrough<K extends string, F, Fs, Hidden, Deep extends 0[]> = F extends {
  readonly options: { readonly multiple: true }
}
  ? never
  : F extends { readonly options: { readonly carries: StandardSchema<unknown, infer Carried> } }
    ? `${RelatedKey<K, F, Fs>}.${KeyIn<Carried, Deep>}`
    : F extends { readonly options: { readonly resource: () => { readonly fields: infer Related } } }
      ? `${RelatedKey<K, F, Fs>}.${FieldPath<Related, Hidden, [...Deep, 0]>}`
      : never

/**
 * The paths a definition's fields reach through relations and groups, three deep: `"customer.country.name"`. `Hidden`
 * takes in the `data` fields, which nothing shows and a currency can be read from.
 */
export type FieldPath<Fs, Hidden = false, Deep extends 0[] = []> = Deep["length"] extends 4
  ? never
  : {
      [K in Exclude<keyof Fs, ComputedKey<Fs>> & string]: Fs[K] extends { readonly type: typeof FieldType.relation }
        ? PathThrough<K, Fs[K], Fs, Hidden, Deep>
        : Fs[K] extends { readonly type: typeof FieldType.group; readonly options: { readonly fields: infer Children } }
          ? `${K}.${FieldPath<Children, Hidden, [...Deep, 0]>}`
          : Fs[K] extends { readonly type: typeof FieldType.lines }
            ? never
            : Fs[K] extends { readonly type: typeof FieldType.data }
              ? Hidden extends true
                ? K
                : never
              : K
    }[Exclude<keyof Fs, ComputedKey<Fs>> & string]
