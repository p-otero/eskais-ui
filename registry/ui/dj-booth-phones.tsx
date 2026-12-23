import { SearchIcon } from "lucide-react"
import type { ReactNode } from "react"

import { Button } from "@/components/ui/button"
import { PhonesRoute, type PhonesOutput } from "@/components/ui/dj-booth-graph"
import { Label } from "@/components/ui/label"
import { Radio, RadioGroup, RadioIndicator } from "@/components/ui/radio-group"
import type { DjBoothPhones } from "@/components/ui/use-dj-booth-phones"

/** The phones' output picker: its options, the button that names the outputs, and what to say when one fails. */
type DjBoothPhoneLabels = {
  /** The popover and its button, apart from the mixer's Phones knob. */
  phonesRoute: string
  phonesOff: string
  /** The split cable option: master on the left channel, phones on the right. */
  phonesSplit: string
  /** An output the browser hasn't named yet, by its place in the list. */
  phonesOutput: (index: number) => string
  findOutputs: string
  /** Why naming the outputs asks for the microphone. */
  findOutputsHint: string
  phonesFailed: string
}

const djBoothPhoneLabels: DjBoothPhoneLabels = {
  phonesRoute: "Phones output",
  phonesOff: "Off",
  phonesSplit: "Split cable: master left, phones right",
  phonesOutput: (index) => `Output ${String(index)}`,
  findOutputs: "Find outputs",
  findOutputsHint:
    "To list your sound cards and headsets by name, the browser asks for the microphone; nothing is recorded.",
  phonesFailed: "The phones couldn't play on that output.",
}

const valueOf = (route: PhonesOutput) => (route.kind === PhonesRoute.device ? `device:${route.id}` : route.kind)

const routeOf = (value: string): PhonesOutput =>
  value.startsWith("device:")
    ? { kind: PhonesRoute.device, id: value.slice("device:".length) }
    : value === PhonesRoute.split
      ? { kind: PhonesRoute.split }
      : { kind: PhonesRoute.none }

/**
 * Where the phones (the cue mix) play: off, a split cable on the main output, or another output such as a USB sound
 * card, where the browser can play to one. It's the body of the phones popover, titled by its own label.
 */
function DjBoothPhoneOutput({
  phones,
  name,
  labels,
  disabled,
}: {
  phones: DjBoothPhones
  name: string
  labels: DjBoothPhoneLabels
  disabled: boolean
}): ReactNode {
  const outputs = phones.canChoose
    ? phones.outputs.map((output, index) => ({
        value: `device:${output.id}`,
        label: output.label || labels.phonesOutput(index + 1),
      }))
    : []
  const options = [
    { value: PhonesRoute.none, label: labels.phonesOff },
    { value: PhonesRoute.split, label: labels.phonesSplit },
    ...outputs,
  ]
  return (
    <div data-slot="dj-booth-phones" className="flex flex-col gap-group text-body-sm">
      <RadioGroup
        aria-label={name}
        disabled={disabled}
        value={valueOf(phones.route)}
        onValueChange={(value) => {
          if (value !== null) phones.choose(routeOf(value))
        }}
      >
        {options.map((option) => (
          <Label key={option.value} className="pointer-coarse:min-h-(--control-height-touch)">
            <Radio value={option.value}>
              <RadioIndicator />
            </Radio>
            {option.label}
          </Label>
        ))}
      </RadioGroup>
      {phones.canChoose && !phones.named ? (
        <div className="flex flex-col items-start gap-items">
          <Button size="sm" variant="outline" disabled={disabled} onClick={phones.find}>
            <SearchIcon />
            {labels.findOutputs}
          </Button>
          <p className="text-caption text-muted-foreground">{labels.findOutputsHint}</p>
        </div>
      ) : null}
      {phones.failed ? (
        <p role="alert" className="text-destructive">
          {labels.phonesFailed}
        </p>
      ) : null}
    </div>
  )
}

export { DjBoothPhoneOutput, djBoothPhoneLabels }
export type { DjBoothPhoneLabels }
