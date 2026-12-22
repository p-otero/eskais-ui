"use client"

import {
  Combobox as ComboboxPrimitive,
  ComboboxClear as ComboboxClearPrimitive,
  ComboboxContent as ComboboxContentPrimitive,
  ComboboxCreate as ComboboxCreatePrimitive,
  ComboboxEmpty as ComboboxEmptyPrimitive,
  ComboboxGroup,
  ComboboxGroupLabel as ComboboxGroupLabelPrimitive,
  ComboboxInput as ComboboxInputPrimitive,
  ComboboxItem as ComboboxItemPrimitive,
  ComboboxItemIndicator as ComboboxItemIndicatorPrimitive,
  ComboboxList,
  ComboboxSeparator as ComboboxSeparatorPrimitive,
  ComboboxTrigger as ComboboxTriggerPrimitive,
  createComboboxController,
  type ComboboxProps as ComboboxPrimitiveProps,
  type ListData,
} from "@ui-sdk/react/combobox"
import { renderElement, type PartProps } from "@ui-sdk/react/primitive"
import { memo, type ComponentProps, type ReactNode } from "react"
import { CheckIcon, ChevronDownIcon, XIcon } from "lucide-react"

import { fieldSurfaceClassName, floatingLabelControls, useFloatingPlaceholder } from "@/components/ui/field"
import { ControlTooltip, type ControlTooltipOption } from "@/components/ui/tooltip"
import {
  listGroupLabelClassName,
  listIndicatorClassName,
  listItemClassName,
  listPopupClassName,
  listSeparatorClassName,
} from "@/components/ui/select"
import { assumeType } from "@/lib/narrow"
import { cn, cnState } from "@/lib/utils"

type WithoutItems<Props> = Props extends unknown ? Omit<Props, "items"> : never

type ComboboxProps<T = string, Multiple extends boolean | undefined = false> = WithoutItems<
  ComboboxPrimitiveProps<T, Multiple>
> & {
  /** The data to render and filter, flat or in groups. A readonly array works too. */
  items?: readonly ListData<T>[number][]
}

/** UI SDK's Combobox, taking `items` as a readonly array too. */
function Combobox<T = string, Multiple extends boolean | undefined = false>(props: ComboboxProps<T, Multiple>) {
  // Workaround: UI SDK 0.1.0-beta.25 types `items` as a mutable array, though it only reads it.
  return <ComboboxPrimitive<T, Multiple> {...assumeType<ComboboxPrimitiveProps<T, Multiple>>(props)} />
}

const iconButtonClassName =
  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-disabled:cursor-not-allowed [&_svg]:size-4"

function ComboboxControl({ className, render, ...props }: PartProps<"div">) {
  return renderElement(
    "div",
    {
      "data-slot": "combobox-control",
      className: cn(
        fieldSurfaceClassName,
        "flex h-field-control w-full min-w-0 items-center gap-inline rounded-control ps-control-x pe-inline text-entry has-aria-invalid:border-destructive has-data-disabled:cursor-not-allowed has-data-disabled:opacity-50 has-[input:focus-visible]:ring-1 has-[input:focus-visible]:ring-ring",
        className,
      ),
      ...props,
    },
    render,
  )
}

function ComboboxInput({ className, placeholder, ...props }: ComponentProps<typeof ComboboxInputPrimitive>) {
  return (
    <ComboboxInputPrimitive
      placeholder={useFloatingPlaceholder(placeholder)}
      className={cnState(
        "h-full w-full min-w-0 bg-transparent outline-none placeholder:text-muted-foreground data-disabled:cursor-not-allowed",
        className,
      )}
      {...props}
    />
  )
}

function ComboboxTrigger({
  className,
  children,
  "aria-label": ariaLabel = "Show options",
  tooltip,
  ...props
}: ComponentProps<typeof ComboboxTriggerPrimitive> & { tooltip?: ControlTooltipOption }) {
  return (
    <ControlTooltip label={ariaLabel} tooltip={tooltip} iconOnly={children === undefined}>
      <ComboboxTriggerPrimitive
        aria-label={ariaLabel}
        className={cnState(`${iconButtonClassName} data-open:[&_svg]:rotate-180`, className)}
        {...props}
      >
        {children ?? <ChevronDownIcon />}
      </ComboboxTriggerPrimitive>
    </ControlTooltip>
  )
}

function ComboboxClear({
  className,
  children,
  "aria-label": ariaLabel = "Clear",
  tooltip,
  ...props
}: ComponentProps<typeof ComboboxClearPrimitive> & { tooltip?: ControlTooltipOption }) {
  return (
    <ControlTooltip label={ariaLabel} tooltip={tooltip} iconOnly={children === undefined}>
      <ComboboxClearPrimitive aria-label={ariaLabel} className={cnState(iconButtonClassName, className)} {...props}>
        {children ?? <XIcon />}
      </ComboboxClearPrimitive>
    </ControlTooltip>
  )
}

function ComboboxContent({ className, ...props }: ComponentProps<typeof ComboboxContentPrimitive>) {
  return <ComboboxContentPrimitive className={cnState(listPopupClassName, className)} {...props} />
}

function ComboboxEmpty({ className, ...props }: ComponentProps<typeof ComboboxEmptyPrimitive>) {
  return (
    <ComboboxEmptyPrimitive
      className={cnState("px-inset-item py-inset-item text-sm text-muted-foreground empty:hidden", className)}
      {...props}
    />
  )
}

type ComboboxItemProps<T> = ComponentProps<typeof ComboboxItemPrimitive<T>>

// Perf: a list renders its options again with each letter typed; an option whose props stayed the same, as most of
// them do when the query narrows or widens, doesn't render.
const ComboboxItem: <T = string>(props: ComboboxItemProps<T>) => ReactNode = memo(function ComboboxItem<T = string>({
  className,
  ...props
}: ComboboxItemProps<T>) {
  return <ComboboxItemPrimitive<T> className={cnState(listItemClassName, className)} {...props} />
})

/** The "Create …" option: it shows while the query matches no label, and `onCreate` saves it. */
function ComboboxCreate({ className, ...props }: ComponentProps<typeof ComboboxCreatePrimitive>) {
  return (
    <ComboboxCreatePrimitive
      className={cnState(cn(listItemClassName, "data-pending:opacity-70 [&_svg]:size-4"), className)}
      {...props}
    />
  )
}

function ComboboxItemIndicator({
  className,
  children,
  ...props
}: ComponentProps<typeof ComboboxItemIndicatorPrimitive>) {
  return (
    <ComboboxItemIndicatorPrimitive className={cnState(listIndicatorClassName, className)} {...props}>
      {children ?? <CheckIcon strokeWidth={2.5} />}
    </ComboboxItemIndicatorPrimitive>
  )
}

function ComboboxGroupLabel({ className, ...props }: ComponentProps<typeof ComboboxGroupLabelPrimitive>) {
  return <ComboboxGroupLabelPrimitive className={cnState(listGroupLabelClassName, className)} {...props} />
}

function ComboboxSeparator({ className, ...props }: ComponentProps<typeof ComboboxSeparatorPrimitive>) {
  return <ComboboxSeparatorPrimitive className={cnState(listSeparatorClassName, className)} {...props} />
}

floatingLabelControls.add(Combobox)

export {
  Combobox,
  ComboboxClear,
  ComboboxContent,
  ComboboxControl,
  ComboboxCreate,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxGroupLabel,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxSeparator,
  ComboboxTrigger,
  createComboboxController,
}
export type { ComboboxController, ComboboxItemState, ListData } from "@ui-sdk/react/combobox"
export type { ComboboxProps }
