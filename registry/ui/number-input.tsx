"use client"

import {
  NumberInput as NumberInputPrimitive,
  NumberInputControl as NumberInputControlPrimitive,
  NumberInputDecrement as NumberInputDecrementPrimitive,
  NumberInputGroup as NumberInputGroupPrimitive,
  NumberInputIncrement as NumberInputIncrementPrimitive,
  NumberInputScrubArea as NumberInputScrubAreaPrimitive,
  NumberInputScrubAreaCursor as NumberInputScrubAreaCursorPrimitive,
  createNumberInputController,
} from "@ui-sdk/react/number-input"
import { announce } from "@ui-sdk/core"
import { formatNumber, isPartialNumber, parseNumber } from "@ui-sdk/core/number"
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type FocusEvent,
  type KeyboardEvent,
} from "react"
import { flushSync } from "react-dom"
import { MinusIcon, PlusIcon } from "lucide-react"

import {
  fieldSurfaceClassName,
  floatingLabelControls,
  useFieldTextInvalid,
  useFloatingPlaceholder,
} from "@/components/ui/field"
import { ControlTooltip, type ControlTooltipOption } from "@/components/ui/tooltip"
import { useExactSetValue } from "@/components/ui/use-exact-set-value"
import { useTypingLocale } from "@/lib/locale"
import { keepsAsTyped, readNumberText, type NumberTextReading } from "@/lib/number-text"
import { cn, cnState } from "@/lib/utils"

type NumberInputText = {
  locale: string
  format: Intl.NumberFormatOptions | undefined
  allowNegative: boolean
  /** Whether the input holds text it can't read, kept as typed. */
  unreadable: boolean
  flag: (input: HTMLInputElement, unreadable: boolean) => void
  message: string
  /** The typed text's nearest bound, as text, for a number outside them; only without `snap`. */
  boundFor: (typed: string) => string | undefined
  hold: (input: HTMLInputElement | null) => void
}

const NumberInputTextContext = createContext<NumberInputText | undefined>(undefined)

const defaultUnreadable = (example: string) => `Enter a number like ${example}.`

function misreadByUiSdk(text: string, { locale, format }: NumberInputText): NumberTextReading | undefined {
  const reading = readNumberText(text, locale, format)
  if (reading.status === "number") return reading.value === parseNumber(text, locale, format) ? undefined : reading
  return keepsAsTyped(reading, text, locale, format) ? reading : undefined
}

function retypeForUiSdk(input: HTMLInputElement, text: string) {
  // Workaround: React's value tracker drops an input event after a plain `value` assignment; the prototype's setter doesn't.
  Reflect.set(HTMLInputElement.prototype, "value", text, input)
  input.dispatchEvent(new Event("input", { bubbles: true }))
}

// Workaround: UI SDK's own beforeinput listener refuses `,` in de-CH and `.` where it isn't a separator; this capture
// listener runs first and lets either through when the text is a number without them.
function letSeparatorsIn(input: HTMLInputElement, text: NumberInputText) {
  const onBeforeInput = (event: InputEvent) => {
    const { data } = event
    if (event.isComposing || !event.inputType.startsWith("insert") || !data) return
    const start = input.selectionStart ?? input.value.length
    const next = input.value.slice(0, start) + data + input.value.slice(input.selectionEnd ?? start)
    const options = { allowNegative: text.allowNegative }
    if (!/[.,]/.test(next) || isPartialNumber(next, text.locale, text.format, options)) return
    if (isPartialNumber(next.replace(/[.,]/g, ""), text.locale, text.format, options)) event.stopImmediatePropagation()
  }
  input.addEventListener("beforeinput", onBeforeInput, { capture: true })
  return () => {
    input.removeEventListener("beforeinput", onBeforeInput, { capture: true })
  }
}

// Spec: the most fraction digits every `Intl.NumberFormat` takes; a longer fraction is past a double's own precision.
const everyFractionDigit = 20

function showingEveryDigit(format: Intl.NumberFormatOptions | undefined): Intl.NumberFormatOptions {
  if (format?.maximumFractionDigits !== undefined || format?.maximumSignificantDigits !== undefined) return format
  return { ...format, maximumFractionDigits: everyFractionDigit }
}

const clamp = (value: number, min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY) =>
  Math.min(Math.max(value, min), max)

type NumberInputProps = ComponentProps<typeof NumberInputPrimitive> & {
  /**
   * `false` keeps the number as it was typed, pasted or set by an agent, whatever `step` is: `step` then only says how
   * far the arrows and the buttons move. `min` and `max` still apply. Default `true`, UI SDK's own: leaving the field
   * rounds 12.34 to the nearest `step`, which is 1 when not given, so 12.
   */
  snap?: boolean
  /**
   * What the field says when typed text reads as two numbers, like `1.234` in fr-FR, or has separators in the wrong
   * places; `example` is 1234.5 in the field's format.
   */
  unreadableMessage?: (example: string) => string
}

/**
 * Typed text is read with `readNumberText`: the locale's decimal separator, or the other of `.` and `,` where it
 * can't be a group separator, so `6.2` is 6.2 in es-ES. Text that could be two numbers stays as typed, invalid.
 */
function NumberInput({
  className,
  locale,
  format: givenFormat,
  onValueChange,
  unreadableMessage = defaultUnreadable,
  snap = true,
  controller: givenController,
  ...props
}: NumberInputProps) {
  const typingLocale = useTypingLocale(locale)
  const format = useMemo(() => (snap ? givenFormat : showingEveryDigit(givenFormat)), [snap, givenFormat])
  const input = useRef<HTMLInputElement | null>(null)
  const changed = useRef(false)
  const [ownController] = useState(createNumberInputController)
  const controller = givenController ?? ownController
  const [unreadable, setUnreadable] = useState(false)
  const showFieldInvalid = useFieldTextInvalid()
  const message = unreadableMessage(
    formatNumber(1234.5, typingLocale, { ...format, useGrouping: true, maximumFractionDigits: 2 }),
  )
  const { min, max } = props
  const allowNegative = (min ?? Number.NEGATIVE_INFINITY) < 0
  useExactSetValue(controller, !snap, (value) => {
    if (!input.current) return undefined
    changed.current = false
    retypeForUiSdk(input.current, formatNumber(clamp(value, min, max), typingLocale, format))
    return changed.current
  })
  const text = useMemo<NumberInputText>(
    () => ({
      locale: typingLocale,
      format,
      allowNegative,
      unreadable,
      message,
      boundFor: (typed) => {
        const reading = snap ? undefined : readNumberText(typed, typingLocale, format)
        if (reading?.status !== "number") return undefined
        const bounded = clamp(reading.value, min, max)
        return bounded === reading.value ? undefined : formatNumber(bounded, typingLocale, format)
      },
      hold: (element) => {
        input.current = element
      },
      flag: (element, invalid) => {
        element.setCustomValidity(invalid ? message : "")
        setUnreadable(invalid)
        showFieldInvalid(invalid)
      },
    }),
    [typingLocale, format, snap, min, max, allowNegative, unreadable, message, showFieldInvalid],
  )
  return (
    <NumberInputTextContext value={text}>
      <NumberInputPrimitive
        locale={typingLocale}
        format={format}
        controller={snap ? givenController : controller}
        onValueChange={(value, details) => {
          if (!snap && details.reason === "input-commit") {
            details.cancel()
            return
          }
          const target = details.event?.target
          if (
            details.reason === "input-change" &&
            target instanceof HTMLInputElement &&
            misreadByUiSdk(target.value, text)
          ) {
            details.cancel()
            return
          }
          if (unreadable && input.current) text.flag(input.current, false)
          onValueChange?.(value, details)
          changed.current = !details.canceled
        }}
        className={cnState("flex flex-col gap-inline", className)}
        {...props}
      />
    </NumberInputTextContext>
  )
}

const NumberInputUnitContext = createContext<string | undefined>(undefined)

function NumberInputGroup({ className, children, ...props }: ComponentProps<typeof NumberInputGroupPrimitive>) {
  const unitId = useId()
  const hasUnit =
    typeof children !== "function" &&
    Children.toArray(children).some((child) => isValidElement(child) && child.type === NumberInputUnit)
  const group = (
    <NumberInputGroupPrimitive
      className={cnState(
        `${fieldSurfaceClassName} flex h-field-control w-full items-center overflow-hidden rounded-control has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring has-aria-invalid:border-destructive`,
        className,
      )}
      {...props}
    >
      {children}
    </NumberInputGroupPrimitive>
  )
  return hasUnit ? <NumberInputUnitContext value={unitId}>{group}</NumberInputUnitContext> : group
}

/** A unit beside the number, like kg or km. A direct child of the group: it describes the control to screen readers. */
function NumberInputUnit({ className, ...props }: ComponentProps<"span">) {
  const id = useContext(NumberInputUnitContext)
  return (
    <span
      id={id}
      data-slot="number-input-unit"
      className={cn("shrink-0 pe-control-x text-body-sm text-muted-foreground select-none", className)}
      {...props}
    />
  )
}

const stepKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown"])

function NumberInputControl({
  className,
  placeholder,
  "aria-describedby": describedBy,
  "aria-invalid": ariaInvalid,
  onBlur,
  onInput,
  onKeyDown,
  ref,
  ...props
}: ComponentProps<typeof NumberInputControlPrimitive>) {
  const unitId = useContext(NumberInputUnitContext)
  const text = useContext(NumberInputTextContext)

  const settleBeforeUiSdk = (event: FocusEvent<HTMLInputElement> | KeyboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    if (!text) return
    const bound = text.boundFor(input.value)
    if (bound !== undefined) {
      flushSync(() => {
        retypeForUiSdk(input, bound)
      })
      return
    }
    const reading = misreadByUiSdk(input.value, text)
    if (!reading) return
    if (reading.status === "number") {
      flushSync(() => {
        retypeForUiSdk(input, reading.text)
      })
      return
    }
    event.preventDefault()
    text.flag(input, true)
    announce(text.message, { priority: "assertive" })
  }

  return (
    <NumberInputControlPrimitive
      ref={(input: HTMLInputElement | null) => {
        if (typeof ref === "function") ref(input)
        else if (ref) ref.current = input
        text?.hold(input)
        return input && text ? letSeparatorsIn(input, text) : undefined
      }}
      aria-invalid={text?.unreadable || ariaInvalid}
      onInput={(event) => {
        onInput?.(event)
        if (text?.unreadable) text.flag(event.currentTarget, false)
      }}
      onBlur={(event) => {
        onBlur?.(event)
        if (!event.defaultPrevented) settleBeforeUiSdk(event)
      }}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.defaultPrevented || event.nativeEvent.isComposing) return
        if (event.key === "Enter" || stepKeys.has(event.key)) settleBeforeUiSdk(event)
      }}
      aria-describedby={[describedBy, unitId].filter(Boolean).join(" ") || undefined}
      placeholder={useFloatingPlaceholder(placeholder)}
      className={cnState(
        "h-full min-w-0 flex-1 bg-transparent px-inline text-center text-entry tabular-nums outline-none placeholder:text-muted-foreground data-disabled:cursor-not-allowed",
        className,
      )}
      {...props}
    />
  )
}

const stepButtonClassName =
  "inline-flex h-full w-control shrink-0 cursor-pointer items-center justify-center text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-accent-foreground data-disabled:cursor-not-allowed data-disabled:opacity-50 data-disabled:hover:bg-transparent [&_svg]:size-4"

function NumberInputDecrement({
  className,
  children,
  "aria-label": ariaLabel = "Decrease",
  tooltip,
  ...props
}: ComponentProps<typeof NumberInputDecrementPrimitive> & { tooltip?: ControlTooltipOption }) {
  return (
    <ControlTooltip label={ariaLabel} tooltip={tooltip} iconOnly={children === undefined}>
      <NumberInputDecrementPrimitive
        aria-label={ariaLabel}
        className={cnState(stepButtonClassName, className)}
        {...props}
      >
        {children ?? <MinusIcon />}
      </NumberInputDecrementPrimitive>
    </ControlTooltip>
  )
}

function NumberInputIncrement({
  className,
  children,
  "aria-label": ariaLabel = "Increase",
  tooltip,
  ...props
}: ComponentProps<typeof NumberInputIncrementPrimitive> & { tooltip?: ControlTooltipOption }) {
  return (
    <ControlTooltip label={ariaLabel} tooltip={tooltip} iconOnly={children === undefined}>
      <NumberInputIncrementPrimitive
        aria-label={ariaLabel}
        className={cnState(stepButtonClassName, className)}
        {...props}
      >
        {children ?? <PlusIcon />}
      </NumberInputIncrementPrimitive>
    </ControlTooltip>
  )
}

function NumberInputScrubArea({ className, ...props }: ComponentProps<typeof NumberInputScrubAreaPrimitive>) {
  return (
    <NumberInputScrubAreaPrimitive
      className={cnState("w-fit cursor-ew-resize select-none data-[orientation=vertical]:cursor-ns-resize", className)}
      {...props}
    />
  )
}

function NumberInputScrubAreaCursor({
  className,
  ...props
}: ComponentProps<typeof NumberInputScrubAreaCursorPrimitive>) {
  return (
    <NumberInputScrubAreaCursorPrimitive className={cnState("text-foreground [&_svg]:size-4", className)} {...props} />
  )
}

floatingLabelControls.add(NumberInput)

export {
  createNumberInputController,
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputScrubArea,
  NumberInputScrubAreaCursor,
  NumberInputUnit,
}
export type { NumberInputProps }
export type { NumberInputController, NumberInputState, NumberInputValueChangeReason } from "@ui-sdk/react/number-input"
