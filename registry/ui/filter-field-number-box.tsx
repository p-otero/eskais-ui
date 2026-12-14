import { Field, FieldLabel } from "@/components/ui/field"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@/components/ui/number-input"
import type { NumberField } from "@/lib/filter-schema"

const quieterThanLegendClassName = "font-normal text-muted-foreground"

function NumberBox({
  label,
  locale,
  value,
  onChange,
  field,
  onSubmit,
}: {
  label: string
  locale?: string
  value: number | undefined
  onChange: (value: number | undefined) => void
  field: NumberField
  onSubmit?: () => void
}) {
  return (
    <Field className="min-w-0 flex-1">
      <FieldLabel className={quieterThanLegendClassName}>{label}</FieldLabel>
      <NumberInput
        locale={locale}
        value={value ?? null}
        min={field.min}
        max={field.max}
        step={field.step}
        snap={field.step !== undefined}
        onValueChange={(next) => {
          onChange(next ?? undefined)
        }}
      >
        <NumberInputGroup>
          <NumberInputControl
            onKeyDown={(event) => {
              if (event.key === "Enter") onSubmit?.()
            }}
          />
        </NumberInputGroup>
      </NumberInput>
    </Field>
  )
}

export { NumberBox }
