"use client"

import { usePart, usePrimitive, type PartProps, type PrimitiveHandle } from "@ui-sdk/react/primitive"
import { useId, type ComponentProps, type ReactNode } from "react"

import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { resourceActionPress } from "@/components/ui/resource-primitive"
import { cnState } from "@/lib/utils"

type PressHandle = PrimitiveHandle<typeof resourceActionPress>

function ActionPressRoot({ press, ...props }: { press: PressHandle } & PartProps<"div">) {
  return usePart(press, "root", {}, props, "div")
}

type ResourceActionMenuItemProps = Omit<ComponentProps<typeof DropdownMenuItem>, "children" | "onSelect" | "render"> & {
  children?: ReactNode
  /** Why it can't run now: the item is off and says why, to people and to an agent that presses it. */
  reason?: string | undefined
  /**
   * Runs it from the menu, which stays open while it runs. An agent's press waits for the run and fails with why it
   * didn't run (a refusal or a failure); a person sees the toast.
   */
  run?: (() => Promise<unknown>) | undefined
  /** What choosing it does; a run it returns is tracked like `run`'s. */
  onSelect?: (() => Promise<unknown> | undefined) | undefined
}

/** A menu item for an action: off with its reason when it can't run, and an agent's press reports how its run ended. */
function ResourceActionMenuItem({
  reason,
  run,
  onSelect,
  disabled,
  children,
  className,
  ...props
}: ResourceActionMenuItemProps) {
  const press = usePrimitive(resourceActionPress, {})
  const id = useId()
  return (
    <DropdownMenuItem
      {...props}
      className={
        reason === undefined ? className : cnState("h-auto min-h-control-sm flex-wrap py-inset-item", className)
      }
      disabled={reason !== undefined || disabled === true}
      {...(reason === undefined ? {} : { "aria-labelledby": `${id}-label`, "aria-describedby": `${id}-reason` })}
      {...(run
        ? { onSelect: () => press.api.track(run()) }
        : onSelect
          ? {
              onSelect: () => {
                const running = onSelect()
                return running ? press.api.track(running) : undefined
              },
            }
          : {})}
      render={(part) => <ActionPressRoot press={press} {...part} />}
    >
      {reason === undefined ? (
        children
      ) : (
        <>
          <span id={`${id}-label`} className="contents">
            {children}
          </span>
          <span className="sr-only">: </span>
          <span
            id={`${id}-reason`}
            data-slot="resource-action-reason"
            className="basis-full text-caption text-muted-foreground"
          >
            {reason}
          </span>
        </>
      )}
    </DropdownMenuItem>
  )
}

export { ResourceActionMenuItem }
export type { ResourceActionMenuItemProps }
