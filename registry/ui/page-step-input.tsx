"use client"

import { Input } from "@/components/ui/input"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import { usePageAssistantLabels } from "@/components/ui/page-assistant-labels"
import { PasswordInput, PasswordInputControl, PasswordInputToggle } from "@/components/ui/password-input"
import { Select } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { stringOf } from "@/lib/narrow"
import { sameValue, type Reading } from "@/lib/page-step"
import { isPlainDate, wordsFor } from "@/lib/page-step-value"

type PageStepInputProps = {
  label: string
  value: Reading | undefined
  onValueChange: (value: Reading) => void
  /** What the step's own control offers, when it's a list. */
  options?: Reading[] | undefined
  /** The kind of control the step writes to. */
  component: string
  secret?: boolean
}

type ChoiceProps = Pick<PageStepInputProps, "label" | "value" | "onValueChange"> & { options: Reading[] }

function ChoiceInput({ label, value, onValueChange, options }: ChoiceProps) {
  const chosen = options.findIndex((option) => sameValue(option.value, value?.value))
  return (
    <Select
      aria-label={label}
      options={options.map(({ text }, index) => ({ value: String(index), label: text }))}
      value={chosen === -1 ? null : String(chosen)}
      onValueChange={(index) => {
        const option = index === null ? undefined : options[Number(index)]
        if (option) onValueChange(option)
      }}
    />
  )
}

/** A field for a value of the kind another control takes: its own list, a switch, a number, a date or text. */
function PageStepInput({ label, value, onValueChange, options, component, secret = false }: PageStepInputProps) {
  const { showSecret } = usePageAssistantLabels()
  const write = (next: unknown) => {
    onValueChange({ value: next, text: wordsFor(undefined, next) })
  }
  if (secret) {
    return (
      <PasswordInput autoComplete="off" value={stringOf(value?.value ?? "")} onValueChange={write}>
        <PasswordInputControl aria-label={label} />
        <PasswordInputToggle aria-label={showSecret} />
      </PasswordInput>
    )
  }
  if (options) return <ChoiceInput {...{ label, value, onValueChange, options }} />
  const held = value?.value
  if (typeof held === "boolean") return <Switch aria-label={label} checked={held} onCheckedChange={write} />
  if (component === "number-input" || typeof held === "number") {
    return (
      <NumberInput value={typeof held === "number" ? held : null} onValueChange={write}>
        <NumberInputGroup>
          <NumberInputControl aria-label={label} className="text-start" />
        </NumberInputGroup>
      </NumberInput>
    )
  }
  const isDate = component === "date-picker" || isPlainDate(held)
  return <Input aria-label={label} type={isDate ? "date" : "text"} value={stringOf(held ?? "")} onValueChange={write} />
}

export { PageStepInput }
export type { PageStepInputProps }
