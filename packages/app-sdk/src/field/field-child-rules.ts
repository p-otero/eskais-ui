import { canContextOf } from "../permissions/permissions.ts"
import type { ResolvedField } from "../resource/resource-resolved.ts"
import type { ResourceFieldContext } from "../resource/resource-types.ts"
import type { ChildContext } from "./field-children.ts"
import type { FieldSaid } from "./field-said.ts"

type Child = ResolvedField<Record<string, unknown>>

const asked = (context: ResourceFieldContext<Record<string, unknown>> | undefined): ChildContext => ({
  record: context?.record ?? {},
  session: context?.session,
  ...canContextOf(context?.session),
})

/** A line's or a group's fields with the rules their parent says of them, by each one's own key. */
export function withChildRules(
  children: readonly Child[],
  { hidden, locked }: { [K in "hidden" | "locked"]?: FieldSaid[K] | undefined },
): Child[] {
  return children.map((child) => {
    const [hides, locks] = [hidden?.[child.field ?? child.key], locked?.[child.field ?? child.key]]
    return {
      ...child,
      ...(hides === undefined ? {} : { ruled: true, hidden: (values, context) => hides(values, asked(context)) }),
      ...(locks === undefined
        ? {}
        : {
            readOnly: (row, context) =>
              child.readOnly(row, context) || locks(context?.values ?? row ?? {}, asked(context)),
          }),
    }
  })
}
